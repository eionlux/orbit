/**
 * OKX v5 REST client. Requests go to same-origin `/api/v5/...` which nginx
 * reverse-proxies to https://www.okx.com so:
 * - zero CORS friction from browser
 * - OKX sees this VPS's egress IP (matches API Key IP whitelist)
 * - API secret NEVER leaves the browser; HMAC-SHA256 signature computed via Web Crypto.
 * POST writes are NEVER auto-retried (prevent duplicate orders).
 */
import { ApiCredential } from '../types';

export class OkxException extends Error {
  code: string;
  sCode?: string;
  constructor(message: string, code: string, sCode?: string) {
    super(message);
    this.name = 'OkxException';
    this.code = code;
    this.sCode = sCode;
  }
}

export function friendlyOkxMessage(raw: string, code: string): string {
  const text = raw || '';
  switch (code) {
    case '50014': {
      // General missing required parameter — never mislabel as spot margin ccy
      const fields: Array<[string, string]> = [
        ['areaCode', '电话区号 areaCode（手机号内部转账必填）'],
        ['ccy', '币种 ccy'],
        ['chain', '链名 chain'],
        ['toAddr', '接收地址/UID toAddr'],
        ['amt', '数量 amt'],
        ['sz', '数量 sz'],
        ['px', '价格 px'],
        ['instId', '交易对 instId'],
      ];
      const hit = fields.find(([k]) => new RegExp(`\\b${k}\\b`, 'i').test(text));
      const detail = hit ? `${hit[0]}（${hit[1]}）` : (text || '请检查必填项是否完整');
      return `请求缺少必填参数：${detail}`;
    }
    case '58203':
      return '请先在 OKX 后台【提币地址管理】添加并验证该接收地址（API 提币白名单）';
    case '58207':
      return '该地址不在 OKX 提币地址白名单内，请前往 OKX【资产管理 → 地址管理】添加并验证后重试';
    case '58213':
      return '内部转账接收方格式不正确：纯数字 UID 会自动指定为 UID 类型；邮箱/手机号请填写完整格式';
    case '58218':
      return '接收方参数有误：请检查 UID、邮箱或手机号格式（手机号需正确选择区号）';
    case '58350':
      return '账户余额不足，请减少数量或先从交易/资金账户划转';
    case '58355':
      return '该 API Key 未开启「提币」权限，或当前 IP 不在该 Key 的 IP 白名单（服务器 IP：187.53.92.63）';
    case '54117':
      return '当前账户模式不支持此杠杆操作（现货杠杆与合约保证金模式受限），请在 OKX 切换账户模式';
    case '50113':
      return 'API 签名验证失败（Invalid Signature）：请检查 Secret 是否填写正确、服务器时间是否同步';
    case '50105':
      return 'API Key 无效或已过期：请检查 ApiKey 与 Passphrase 是否匹配';
    case '50111':
      return 'API Key 不匹配该账户（无效的 Key / 模拟盘与实盘 Key 混用），请核对是否勾选模拟盘';
    case '50114':
      return 'API Key IP 不在白名单：请在 OKX API 管理中放行本服务器 IP 187.53.92.63';
    case '50013':
      return 'OKX 系统繁忙，请稍后手动重试';
    default:
      return text || `OKX 请求失败（错误码 ${code}）`;
  }
}

function b64FromBuffer(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret) as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message) as BufferSource);
  return b64FromBuffer(sig);
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? '?' + parts.join('&') : '';
}

async function request<T = any>(
  cred: ApiCredential | null,
  method: 'GET' | 'POST',
  path: string,
  opts?: { query?: Record<string, string | number | boolean | undefined | null>; body?: unknown },
): Promise<T[]> {
  const queryStr = opts?.query ? qs(opts.query) : '';
  const reqPath = path + queryStr; // signed path (origin excluded, matches OKX spec)
  const hasBody = method === 'POST';
  const bodyStr = hasBody ? JSON.stringify(opts?.body ?? {}) : '';

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cred) {
    const timestamp = new Date().toISOString(); // YYYY-MM-DDTHH:mm:ss.SSSZ
    const prehash = timestamp + method + reqPath + bodyStr;
    headers['OK-ACCESS-KEY'] = cred.apiKey;
    headers['OK-ACCESS-SIGN'] = await hmacSha256Base64(cred.secret, prehash);
    headers['OK-ACCESS-TIMESTAMP'] = timestamp;
    headers['OK-ACCESS-PASSPHRASE'] = cred.passphrase;
    if (cred.demoTrading) headers['x-simulated-trading'] = '1';
  }
  if (hasBody) headers['Content-Type'] = 'application/json';

  const maxAttempts = method === 'GET' ? 2 : 1;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), method === 'POST' ? 20000 : 15000);
      let res: Response;
      try {
        res = await fetch(reqPath, {
          method,
          headers,
          body: hasBody ? bodyStr : undefined,
          signal: ctrl.signal,
          cache: 'no-store',
        });
      } finally {
        clearTimeout(timer);
      }

      const rawText = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new OkxException(
          res.status === 403 || res.status === 451
            ? `网络或地区限制（HTTP ${res.status}），请检查网络中转`
            : `服务器返回非 JSON 数据（HTTP ${res.status}）`,
          String(res.status),
        );
      }
      if (!json || typeof json !== 'object') {
        throw new OkxException('OKX 返回格式异常', String(res.status));
      }
      if (String(json.code) === 'GATE_LOCKED') {
        try { window.dispatchEvent(new CustomEvent('orbit:gate-locked')); } catch { /* noop */ }
        throw new OkxException('访问口令未解锁或会话已锁定', 'GATE_LOCKED');
      }
      if (String(json.code) === '0') {
        // Order endpoints return HTTP 200 + code=0 but per-item sCode != 0
        const data = Array.isArray(json.data) ? json.data : [];
        if (method === 'POST') {
          for (const item of data) {
            if (item && item.sCode !== undefined && String(item.sCode) !== '0') {
              const sc = String(item.sCode);
              const rawMsg = String(item.sMsg || '');
              throw new OkxException(friendlyOkxMessage(rawMsg, sc), String(json.code), sc);
            }
          }
        }
        return data as T[];
      }
      const code = String(json.code ?? 'unknown');
      const msg = String(json.msg || '');
      throw new OkxException(friendlyOkxMessage(msg, code), code);
    } catch (e) {
      lastErr = e;
      if (method === 'POST') throw e; // never auto-retry POST
      const isAbort = e instanceof Error && e.name === 'AbortError';
      if (e instanceof OkxException && e.code !== '50013') throw e;
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, isAbort ? 300 : 800));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('网络请求失败，请稍后重试');
}

export const pubGet = <T = any>(path: string, query?: Record<string, string | number | boolean | undefined | null>) =>
  request<T>(null, 'GET', path, { query });

export const privGet = <T = any>(cred: ApiCredential, path: string, query?: Record<string, string | number | boolean | undefined | null>) =>
  request<T>(cred, 'GET', path, { query });

export const privPost = <T = any>(cred: ApiCredential, path: string, body: unknown) =>
  request<T>(cred, 'POST', path, { body });

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9375;
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${join(tmpdir(), 'orbit-bal-prof-' + Date.now())}`, `--remote-debugging-port=${port}`,
  '--window-size=1440,1000', 'about:blank',
], { stdio: 'ignore' });

let pageWsUrl = null;
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) { pageWsUrl = page.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(200);
}
const ws = new WebSocket(pageWsUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const fulfill = (requestId, obj) => send('Fetch.fulfillRequest', {
  requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
  body: Buffer.from(JSON.stringify(obj)).toString('base64'),
});
ws.onmessage = async (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    return;
  }
  if (msg.method === 'Fetch.requestPaused') {
    const { requestId, request } = msg.params;
    try {
      const path = new URL(request.url).pathname;
      if (path.includes('/market/')) await send('Fetch.continueRequest', { requestId });
      else if (path.endsWith('/account/balance')) {
        await fulfill(requestId, {
          code: '0',
          data: [{
            totalEq: '500.00',
            availEq: '', // 模拟 OKX 经典账户/部分模式下不返回总 availEq
            uTime: String(Date.now()),
            details: [
              { ccy: 'USDT', eq: '500', cashBal: '500', availBal: '234.56', availEq: '234.56', frozenBal: '265.44', eqUsd: '500' },
            ],
          }],
        });
      } else if (path.endsWith('/account/config')) {
        await fulfill(requestId, { code: '0', data: [{ acctLv: '1', posMode: 'long_short_mode' }] });
      } else {
        await fulfill(requestId, { code: '0', data: [] });
      }
    } catch { try { await send('Fetch.continueRequest', { requestId }); } catch {} }
  }
};
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};
async function setVal(sel, value) {
  await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v5/*', requestStage: 'Request' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
  await sleep(2800);
  if (await evalJs(`Boolean(document.querySelector('.gate-card'))`)) {
    await setVal('input[name="username"]', USER);
    await setVal('input[name="password"]', PASS);
    await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
  }
  for (let i = 0; i < 25; i++) { await sleep(400); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) break; }

  await evalJs(`document.querySelector('button[title="API 与系统设置"]').click()`);
  await sleep(900);
  await setVal('form input[placeholder*="主账户"]', '余额回退测试');
  await setVal('input[placeholder*="xxxxxxxx"]', '11111111-2222-3333-4444-555555555555');
  const passSel = `Array.from(document.querySelectorAll('form input[type="password"]'))`;
  await evalJs(`(() => { const el = ${passSel}[0]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 's'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evalJs(`(() => { const el = ${passSel}[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'p'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evalJs(`document.querySelector('form button[type="submit"]').click()`);
  await sleep(3000);

  await evalJs(`localStorage.setItem('orbit_web_last_inst', 'BTC-USDT-SWAP');`);
  await send('Page.reload');
  await sleep(6500);
  await evalJs(`(() => { const t = document.querySelector('.ticket-body'); Array.from(t.querySelectorAll('.seg button')).find(b => b.textContent.trim() === '永续')?.click(); })()`);
  await sleep(2000);

  const availRowText = await evalJs(`(() => {
    const t = document.querySelector('.ticket-body');
    const row = Array.from(t.querySelectorAll('div')).find(d => d.className.includes('between') && d.textContent.startsWith('可用余额'));
    return row ? row.innerText : 'row-not-found';
  })()`);
  console.log('SWAP 可用余额行（期望含 234.56，不再是 0.00）:', JSON.stringify(availRowText));
  if (!availRowText.includes('234.56')) { console.error('FAIL: balance fallback did not work'); process.exit(2); }
  console.log('PASS: balance fallback works');
} catch (e) {
  console.error('QA ERROR:', e);
  process.exit(1);
} finally {
  try { await send('Browser.close'); } catch {}
  process.exit(0);
}

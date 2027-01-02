import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = join(tmpdir(), 'orbit-kline-pull-qa');
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9366;
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${join(tmpdir(), 'orbit-pull-prof-' + Date.now())}`, `--remote-debugging-port=${port}`,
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
const errors = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

const candleCache = new Map();
async function getCandles(instId) {
  const key = instId || 'BTC-USDT';
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < 30000) return hit.rows;
  const r = await fetch(`https://trade.cerecin.xyz/api/v5/market/candles?instId=${key}&bar=15m&limit=100`, { headers: globalThis.__ck ? { Cookie: globalThis.__ck } : {} });
  const j = await r.json();
  const rows = (j.data || []).map((x) => ({ ts: Number(x[0]), close: Number(x[4]), high: Number(x[2]), low: Number(x[3]) })).sort((a, b) => a.ts - b.ts);
  candleCache.set(key, { at: Date.now(), rows });
  return rows;
}

const posForSwap = async () => {
  const rows = await getCandles('BTC-USDT-SWAP');
  const ref = rows[rows.length - 25].close;
  return [{
    instId: 'BTC-USDT-SWAP', instType: 'SWAP', posSide: 'long', pos: '12', avgPx: String(ref),
    markPx: String(rows[rows.length - 1].close), liqPx: String(ref * 0.5), upl: '10', uplRatio: '0.01',
    lever: '5', margin: '1000', imr: '100', mgnMode: 'cross', notionalUsd: '5000', cTime: '1', uTime: '1',
  }];
};

const fillsFor = async (instId) => {
  const rows = await getCandles(instId);
  const picks = [{ i: rows.length - 35, side: 'buy' }, { i: rows.length - 20, side: 'sell' }, { i: rows.length - 10, side: 'buy' }, { i: rows.length - 4, side: 'sell' }];
  const isSpot = !instId.endsWith('-SWAP');
  return picks.map((p, idx) => {
    const c = rows[Math.max(0, p.i)];
    return {
      tradeId: String(700 + idx), ordId: String(600 + idx), instId, instType: isSpot ? 'SPOT' : 'SWAP',
      side: p.side, fillPx: c.close.toFixed(1), fillSz: isSpot ? '0.01' : '1', ts: String(c.ts + 3000),
    };
  }).sort((a, b) => Number(b.ts) - Number(a.ts));
};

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
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
  if (msg.method === 'Fetch.requestPaused') {
    const { requestId, request } = msg.params;
    try {
      const u = new URL(request.url);
      const path = u.pathname;
      const instId = u.searchParams.get('instId') || 'BTC-USDT';
      if (path.includes('/market/')) await send('Fetch.continueRequest', { requestId });
      else if (path.endsWith('/account/positions')) await fulfill(requestId, { code: '0', data: await posForSwap() });
      else if (path.includes('/trade/fills')) await fulfill(requestId, { code: '0', data: await fillsFor(instId) });
      else if (path.endsWith('/account/config')) await fulfill(requestId, { code: '0', data: [{ acctLv: '3', posMode: 'long_short_mode' }] });
      else if (path.includes('/account/balance')) await fulfill(requestId, { code: '0', data: [{ totalEq: '100000', details: [] }] });
      else await fulfill(requestId, { code: '0', data: [] });
    } catch {
      try { await send('Fetch.continueRequest', { requestId }); } catch {}
    }
  }
};

const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(s.data, 'base64'));
};
async function setVal(sel, value) {
  await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
async function dragSelector(sel, dy) {
  const r = await evalJs(`(() => { const b = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return b ? { x: b.x + b.width/2, y: b.y + b.height/2 } : null; })()`);
  if (!r) throw new Error('handle not found ' + sel);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y + (dy * i) / 10, button: 'left', buttons: 1 });
    await sleep(20);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(500);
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
  { const cs = await send('Storage.getCookies'); const c = (cs.cookies || []).find((x) => x.name === 'orbit_gate'); globalThis.__ck = c ? 'orbit_gate=' + c.value : ''; }

  await evalJs(`document.querySelector('button[title="API 与系统设置"]').click()`);
  await sleep(900);
  await setVal('form input[placeholder*="主账户"]', '拉出测试账户');
  await setVal('input[placeholder*="xxxxxxxx"]', '11111111-2222-3333-4444-555555555555');
  const passSel = `Array.from(document.querySelectorAll('form input[type="password"]'))`;
  await evalJs(`(() => { const el = ${passSel}[0]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 's'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evalJs(`(() => { const el = ${passSel}[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'p'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evalJs(`document.querySelector('form button[type="submit"]').click()`);
  await sleep(3000);

  await evalJs(`localStorage.setItem('orbit_web_last_cred_', ''); localStorage.setItem('orbit_web_last_inst', 'BTC-USDT-SWAP');`);
  await send('Page.reload');
  await sleep(8000);

  const snap = `(() => ({
    hasCost: Boolean(document.querySelector('[data-testid="ov-cost-line"]')),
    hasTp: Boolean(document.querySelector('[data-test="ov-tp-line"]')) || Boolean(document.querySelector('[data-testid="ov-tp-line"]')),
    hasSl: Boolean(document.querySelector('[data-testid="ov-sl-line"]')),
    costY: Number(document.querySelector('[data-testid="ov-cost-line"]')?.getAttribute('data-y') || 0),
    tpY: Number(document.querySelector('[data-testid="ov-tp-line"]')?.getAttribute('data-y') || 0),
    slY: Number(document.querySelector('[data-testid="ov-sl-line"]')?.getAttribute('data-y') || 0),
    tpVal: document.querySelector('[data-testid="ov-tp-val"]')?.textContent || document.querySelector('[data-testid="ov-tp-val"]')?.textContent || '',
  }))()`;
  const snapExpr = snap.replace('data-testid="ov-tp-val"', 'ov-tp-val');

  const initial = await evalJs(snap);
  console.log('1) Default state (expect hasCost true, hasTp false, hasSl false):', JSON.stringify(initial));
  await shot('01-default-only-cost-line.png');

  await dragSelector('[data-testid="ov-pull-handle"]', -70);
  const afterUp = await evalJs(snapExpr);
  console.log('2) After pull handle UP 70px (expect hasTp true, hasSl false, tpY < costY):', JSON.stringify(afterUp));
  await shot('02-pulled-up-tp.png');

  await dragSelector('[data-testid="ov-pull-handle"]', 60);
  const afterDown = await evalJs(snapExpr);
  console.log('3) After pull handle DOWN 60px (expect hasTp true and hasSl true, slY > costY):', JSON.stringify(afterDown));
  await shot('03-pulled-down-sl.png');

  await evalJs(`document.querySelector('[data-testid="tp-sl-draft-bar"] button.btn-primary')?.click()`);
  await sleep(1000);
  const modal = await evalJs(`(() => { const p = Array.from(document.querySelectorAll('.modal-overlay input[type="number"]')).map(i => i.value); return { open: Boolean(document.querySelector('.modal-overlay')), inputs: p }; })()`);
  console.log('4) Prefill modal inputs (sz, tp, tpOrd, sl, slOrd):', JSON.stringify(modal));
  await shot('04-modal-prefilled-from-pulled.png');

  await evalJs(`document.querySelector('.modal-overlay button[aria-label="关闭"]')?.click()`);
  await sleep(300);
  await evalJs(`document.querySelector('[data-testid="ov-tp-remove"]')?.click()`);
  await sleep(400);
  console.log('5) After removing TP via X (hasTp false, hasSl true):', JSON.stringify(await evalJs(snapExpr)));

  console.log('Runtime exceptions:', errors.length ? errors : 'NONE');
} catch (e) {
  console.error('QA ERROR:', e);
} finally {
  try { await send('Browser.close'); } catch {}
  process.exit(0);
}


import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = join(tmpdir(), 'orbit-kline-overlay-qa');
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9361;
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${join(tmpdir(), 'orbit-kline-prof-' + Date.now())}`, `--remote-debugging-port=${port}`,
  '--window-size=1440,1000', 'about:blank',
], { stdio: 'ignore' });

async function getWsUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP not ready');
}

const ws = new WebSocket(await getWsUrl());
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

// Cache candles & position refs fetched from real public market data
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

const posForSwap = async (instId) => {
  const rows = await getCandles(instId);
  const ref = rows.length > 30 ? rows[rows.length - 30].close : rows[rows.length - 1]?.close || 90000;
  return [{
    instId, instType: 'SWAP', posSide: 'long', pos: '12', availPos: '12', avgPx: String(ref),
    markPx: String(rows[rows.length - 1]?.close || ref), liqPx: String(ref * 0.5), upl: '12.5',
    uplRatio: '0.02', lever: '5', margin: String(ref * 12 * 0.01 * 0.2), imr: String(ref * 0.024),
    mgnMode: 'cross', notionalUsd: String(ref * 0.12), cTime: String(Date.now() - 3600000), uTime: String(Date.now()),
  }];
};

const fillsFor = async (instId) => {
  const rows = await getCandles(instId);
  if (rows.length < 20) return [];
  const picks = [
    { i: rows.length - 40, side: 'buy' },
    { i: rows.length - 32, side: 'buy' },
    { i: rows.length - 22, side: 'sell' },
    { i: rows.length - 16, side: 'buy' },
    { i: rows.length - 8, side: 'sell' },
    { i: rows.length - 4, side: 'buy' },
  ];
  const isSpot = !instId.endsWith('-SWAP');
  return picks.map((p, idx) => {
    const c = rows[Math.max(0, p.i)];
    return {
      tradeId: String(900000 + idx), ordId: String(800000 + idx), instId, instType: isSpot ? 'SPOT' : 'SWAP',
      side: p.side, posSide: 'long', fillPx: c.close.toFixed(isSpot ? 1 : 2), fillSz: isSpot ? '0.003' : '2',
      fee: '0.01', feeCcy: 'USDT', ts: String(c.ts + 5000),
    };
  }).sort((a, b) => Number(b.ts) - Number(a.ts));
};

const fulfill = (requestId, obj) => send('Fetch.fulfillRequest', {
  requestId, responseCode: 200,
  responseHeaders: [
    { name: 'Content-Type', value: 'application/json; charset=utf-8' },
    { name: 'Access-Control-Allow-Origin', value: '*' },
  ],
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
  if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
  }
  if (msg.method === 'Fetch.requestPaused') {
    const { requestId, request } = msg.params;
    try {
      const u = new URL(request.url);
      const path = u.pathname;
      const instId = u.searchParams.get('instId') || 'BTC-USDT';
      if (path.includes('/api/v5/market/')) {
        await send('Fetch.continueRequest', { requestId });
      } else if (path.endsWith('/account/positions')) {
        await fulfill(requestId, { code: '0', msg: '', data: await posForSwap('BTC-USDT-SWAP') });
      } else if (path.includes('/trade/fills-history') || path.includes('/trade/fills')) {
        await fulfill(requestId, { code: '0', msg: '', data: await fillsFor(instId) });
      } else if (path.endsWith('/account/config')) {
        await fulfill(requestId, { code: '0', msg: '', data: [{ acctLv: '3', posMode: 'long_short_mode', uid: '123456' }] });
      } else if (path.includes('/trade/orders-algo-pending') || path.includes('/trade/orders-pending') || path.includes('/trade/orders-history')) {
        await fulfill(requestId, { code: '0', msg: '', data: [] });
      } else if (path.includes('/account/balance')) {
        await fulfill(requestId, { code: '0', msg: '', data: [{ totalEq: '100000', adjEq: '100000', details: [] }] });
      } else {
        await fulfill(requestId, { code: '0', msg: '', data: [] });
      }
    } catch (e) {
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
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outDir, name), Buffer.from(s.data, 'base64'));
};
async function setVal(sel, value) {
  await evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) throw new Error('no element ' + ${JSON.stringify(sel)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}

await send('Runtime.enable');
await send('Page.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v5/*', requestStage: 'Request' }] });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(3000);

// 1) Login with super admin
if (await evalJs(`Boolean(document.querySelector('.gate-card'))`)) {
  await setVal('input[name="username"]', USER);
  await setVal('input[name="password"]', PASS);
  await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
}
for (let i = 0; i < 25; i++) { await sleep(400); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) break; }
console.log('Logged in:', await evalJs(`Boolean(document.querySelector('.topbar'))`));
console.log('Legend in topnav (expect false):', await evalJs(`document.querySelector('.topnav')?.innerText.includes('Legend')`));
console.log('Legend on home page (expect false):', await evalJs(`document.body.innerText.includes('Legend')`));

globalThis.__ck = '';
{ const ckRes = await send('Storage.getCookies'); const ck = (ckRes.cookies || []).find(x => x.name === 'orbit_gate'); if (ck) globalThis.__ck = 'orbit_gate=' + ck.value; console.log('Gate cookie captured for test:', Boolean(globalThis.__ck)); }
// 2) Bind dummy API via UI (network mocked by Fetch interception)
await evalJs(`document.querySelector('button[title="API 与系统设置"]').click()`);
await sleep(1000);
await setVal('form input[placeholder*="主账户"]', 'K线测试账户');
await setVal('input[placeholder*="xxxxxxxx"]', '11111111-2222-3333-4444-555555555555');
const passSel = `Array.from(document.querySelectorAll('form input[type="password"]'))`;
await evalJs(`(() => { const el = ${passSel}[0]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'dummy-secret'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await evalJs(`(() => { const el = ${passSel}[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'dummy-pass'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await evalJs(`document.querySelector('form button[type="submit"]').click()`);
await sleep(3500);
console.log('Saved profile count:', await evalJs(`JSON.parse(localStorage.getItem('orbit_web_profiles_v1') || '[]').length`));

// 3) Go to trade terminal (default BTC-USDT spot) and check marks + spot cost
await evalJs(`Array.from(document.querySelectorAll('.topnav-btn')).find(b => b.textContent.includes('交易终端')).click()`);
await sleep(5500);
const spotState = await evalJs(`(() => ({
  buyMarks: document.querySelectorAll('[data-testid="mark-buy"]').length,
  sellMarks: document.querySelectorAll('[data-testid="mark-sell"]').length,
  buyBg: getComputedStyle(document.querySelector('[data-testid="mark-buy"]') || document.body).backgroundColor,
  sellBg: getComputedStyle(document.querySelector('[data-testid="mark-sell"]') || document.body).backgroundColor,
  hasCost: Boolean(document.querySelector('[data-testid="ov-cost-line"]')),
  costY: Number(document.querySelector('[data-testid="ov-cost-line"]')?.getAttribute('data-y') || 0),
  hasTp: Boolean(document.querySelector('[data-testid="ov-tp-line"]')),
  tpY: Number(document.querySelector('[data-testid="ov-tp-line"]')?.getAttribute('data-y') || 0),
  slY: Number(document.querySelector('[data-testid="ov-sl-line"]')?.getAttribute('data-y') || 0),
}))()`);
console.log('SPOT state:', JSON.stringify(spotState));
console.log('SPOT ov-layer:', JSON.stringify(await evalJs(`(() => { const o = document.querySelector('.ov-layer'); return { kids: o?.childElementCount, ds: o ? Object.assign({}, o.dataset) : null, htmlHead: o ? o.innerHTML.slice(0,300) : '' }; })()`)));
await shot('01-spot-marks-cost.png');

// 4) Switch to perpetual BTC-USDT-SWAP via localStorage + reload to test position cost & drag
await evalJs(`localStorage.setItem('orbit_web_last_inst', 'BTC-USDT-SWAP')`);
await send('Page.reload');
await sleep(8000);
const perpBefore = await evalJs(`(() => {
  const yOf = (id) => Number(document.querySelector(id)?.getAttribute('data-y') || 0);
  const tpChip = document.querySelector('[data-testid="ov-tp-chip"]')?.getBoundingClientRect();
  return {
    inst: localStorage.getItem('orbit_web_last_inst'),
    hasCost: Boolean(document.querySelector('[data-testid="ov-cost-line"]')),
    hasTp: Boolean(document.querySelector('[data-testid="ov-tp-line"]')),
    hasSl: Boolean(document.querySelector('[data-testid="ov-sl-line"]')),
    tpY: yOf('[data-testid="ov-tp-line"]'), costY: yOf('[data-testid="ov-cost-line"]'), slY: yOf('[data-testid="ov-sl-line"]'),
    tpValText: document.querySelector('[data-testid="ov-tp-val"]')?.textContent,
    chipRect: tpChip ? { x: tpChip.x, y: tpChip.y, w: tpChip.width, h: tpChip.height } : null,
    buyCount: document.querySelectorAll('[data-testid="mark-buy"]').length,
    sellCount: document.querySelectorAll('[data-testid="mark-sell"]').length,
  };
})()`);
console.log('PERP before drag:', JSON.stringify(perpBefore));
console.log('PERP ov-layer:', JSON.stringify(await evalJs(`(() => { const o = document.querySelector('.ov-layer'); return { kids: o?.childElementCount, ds: o ? Object.assign({}, o.dataset) : null }; })()`)));
await shot('02-perp-before-drag.png');

// Drag TP handle downward by 50px using real CDP mouse events
if (perpBefore.chipRect) {
  const cx = perpBefore.chipRect.x + perpBefore.chipRect.w / 2;
  const cy = perpBefore.chipRect.y + perpBefore.chipRect.h / 2;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
  for (let s = 1; s <= 10; s++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy + s * 5, button: 'left', buttons: 1 });
    await sleep(25);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy + 50, button: 'left', buttons: 0, clickCount: 1 });
}
await sleep(800);
const afterDrag = await evalJs(`(() => ({
  tpValText: document.querySelector('[data-testid="ov-tp-val"]')?.textContent,
  draftBar: Boolean(document.querySelector('[data-testid="tp-sl-draft-bar"]')),
  tpY: Number(document.querySelector('[data-testid="ov-tp-line"]')?.getAttribute('data-y') || 0),
}))()`);
console.log('PERP after drag down 50px:', JSON.stringify(afterDrag));
await shot('03-perp-after-drag.png');

// Click confirm button to open TpSlModal and verify prefill
await evalJs(`Array.from(document.querySelectorAll('[data-testid="tp-sl-draft-bar"] button')).find(b => b.textContent.includes('确认挂到交易所'))?.click()`);
await sleep(1200);
const modalState = await evalJs(`(() => {
  const m = document.querySelector('.modal-overlay');
  if (!m) return { open: false };
  const nums = Array.from(m.querySelectorAll('input[type="number"]')).map(i => i.value);
  return { open: true, numberInputs: nums, hasExpectedTp: nums.some(v => Math.abs(Number(v) - Number(${JSON.stringify(afterDrag.tpValText || '0').replace(/,/g, '')})) < 0.0001) };
})()`);
console.log('TpSlModal prefilled:', JSON.stringify(modalState));
await shot('04-tpsl-modal-prefilled.png');

// Light skin check after closing modal
await evalJs(`document.querySelector('.modal-overlay button[aria-label="关闭"]')?.click()`);
await sleep(400);
await evalJs(`document.querySelector('button[title="切换白色皮肤"]')?.click()`);
await sleep(1200);
console.log('Light skin cost line present:', await evalJs(`Boolean(document.querySelector('[data-testid="ov-cost-line"]'))`));
console.log('Light skin buy marker color:', await evalJs(`getComputedStyle(document.querySelector('[data-testid="mark-buy"]')).backgroundColor`));
await shot('05-light-skin-tpsl.png');
console.log('Runtime exceptions:', errors.length ? errors : 'NONE');
await send('Browser.close').catch(() => {});
process.exit(0);






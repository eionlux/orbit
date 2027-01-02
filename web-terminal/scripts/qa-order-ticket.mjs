import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = join(tmpdir(), 'orbit-kline-pull-qa');
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9372;
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${join(tmpdir(), 'orbit-ticket-prof-' + Date.now())}`, `--remote-debugging-port=${port}`,
  '--window-size=1440,1100', 'about:blank',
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
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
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
const clickTicketBtn = (label) => evalJs(`(() => {
  const t = document.querySelector('.ticket-body');
  if (!t) return 'no-ticket';
  const b = Array.from(t.querySelectorAll('button')).find(x => x.textContent.trim() === ${JSON.stringify(label)} && !x.closest('.seg-btn.grow') || x.textContent.trim() === ${JSON.stringify(label)} && x.closest('.seg'));
  const target = Array.from(t.querySelectorAll('button')).find(x => x.textContent.trim() === ${JSON.stringify(label)} && x.closest('.seg'));
  if (!target) return 'not-found';
  target.click();
  return 'ok';
})()`);

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
  await sleep(2800);
  if (await evalJs(`Boolean(document.querySelector('.gate-card'))`)) {
    await setVal('input[name="username"]', USER);
    await setVal('input[name="password"]', PASS);
    await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
  }
  for (let i = 0; i < 25; i++) { await sleep(400); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) break; }

  // Switch to spot instrument & ensure SPOT selected in ticket
  await evalJs(`localStorage.setItem('orbit_web_last_inst', 'BTC-USDT')`);
  await send('Page.reload');
  await sleep(6500);
  await evalJs(`(() => { const t = document.querySelector('.ticket-body'); if (t) Array.from(t.querySelectorAll('.seg button')).find(b => b.textContent.trim() === '现货')?.click(); })()`);
  await sleep(1000);

  const spotInfo = await evalJs(`(() => {
    const t = document.querySelector('.ticket-body');
    const texts = Array.from(t.querySelectorAll('button')).map(b => b.textContent.trim());
    const sideTop = t.querySelector('[data-testid="order-side-switch"]')?.getBoundingClientRect().top;
    const typeTop = t.querySelector('[data-testid="order-type-switch"]')?.getBoundingClientRect().top;
    const estText = t.querySelector('[data-testid="order-est-box"]')?.innerText || '';
    const tpslLabel = Array.from(t.querySelectorAll('label span')).map(s => s.textContent.trim()).find(s => s.includes('止盈止损')) || '';
    return {
      hasCashOrMarginTab: texts.some(x => x === '杠杆' || x === '现金'),
      sideAboveLimitMarket: sideTop < typeTop,
      sideButtons: Array.from(t.querySelectorAll('[data-testid="order-side-switch"] button')).map(b => b.textContent.trim()),
      estText, estHasRemovedItems: estText.includes('名义') || estText.includes('数量') || estText.includes('张数'),
      tpslLabel, hasOldTpslWording: t.innerText.includes('附带止盈止损'),
      ticketScrollH: t.scrollHeight,
      hasQuickLev: t.innerText.includes('快捷杠杆'),
      syncPresent: texts.includes('同步'),
    };
  })()`);
  console.log('SPOT:', JSON.stringify(spotInfo, null, 2));
  await shot('ticket-01-spot-compact.png');

  // Switch to SWAP
  await evalJs(`(() => { const t = document.querySelector('.ticket-body'); Array.from(t.querySelectorAll('.seg button')).find(b => b.textContent.trim() === '永续')?.click(); })()`);
  await sleep(1600);
  const swapBefore = await evalJs(`(() => {
    const t = document.querySelector('.ticket-body');
    const texts = Array.from(t.querySelectorAll('button')).map(b => b.textContent.trim());
    const sideTop = t.querySelector('[data-testid="order-side-switch"]')?.getBoundingClientRect().top;
    const typeTop = t.querySelector('[data-testid="order-type-switch"]')?.getBoundingClientRect().top;
    return {
      hasCrossIso: texts.includes('全仓') && texts.includes('逐仓'),
      syncPresent: texts.includes('同步'),
      hasQuickLev: t.innerText.includes('快捷杠杆'),
      sideAboveLimitMarket: sideTop < typeTop,
      sideButtons: Array.from(t.querySelectorAll('[data-testid="order-side-switch"] button')).map(b => b.textContent.trim()),
      levPanelInitiallyOpen: Boolean(t.querySelector('[data-testid="lev-slider-panel"]')),
      estText: t.querySelector('[data-testid="order-est-box"]')?.innerText || '',
      tpslLabel: Array.from(t.querySelectorAll('label span')).map(s => s.textContent.trim()).find(s => s.includes('止盈止损')) || '',
      ticketScrollH: t.scrollHeight,
      chipText: t.querySelector('[data-testid="lev-toggle"]')?.textContent || t.querySelector('[data-testid="lev-toggle"]')?.textContent || '',
    };
  })()`);
  console.log('SWAP BEFORE CLICK LEVERAGE:', JSON.stringify(swapBefore, null, 2));

  // Click leverage box -> slider panel appears
  await evalJs(`document.querySelector('[data-testid="lev-toggle"]')?.click()`);
  await sleep(400);
  const levPanel = await evalJs(`(() => {
    const p = document.querySelector('[data-testid="lev-slider-panel"]');
    if (!p) return { open: false };
    return { open: true, text: p.innerText, rangeCount: p.querySelectorAll('input[type="range"]').length, optionLists: p.querySelectorAll('ul, select, [role="listbox"]').length };
  })()`);
  console.log('LEVERAGE PANEL AFTER CLICK:', JSON.stringify(levPanel));

  // Test slider mapping: 0 -> 1x, 25 -> ~6x, 50 -> 10x, 100 -> maxLever(100)
  const results = {};
  for (const v of [0, 25, 50, 100]) {
    await evalJs(`(() => {
      const s = document.querySelector('[data-testid="lev-slider"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, '${v}');
      s.dispatchEvent(new Event('input', { bubbles: true }));
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(150);
    results[v] = await evalJs(`document.querySelector('[data-testid="lev-toggle"] strong')?.textContent || ''`);
  }
  console.log('SLIDER MAPPING (0->1x, 50->10x expected):', JSON.stringify(results));
  await shot('ticket-02-swap-slider-open.png');

  console.log('Runtime exceptions:', errors.length ? errors : 'NONE');
} catch (e) {
  console.error('QA ERROR:', e);
} finally {
  try { await send('Browser.close'); } catch {}
  process.exit(0);
}

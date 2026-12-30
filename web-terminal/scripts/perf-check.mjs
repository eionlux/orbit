import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = process.argv[2] || join(tmpdir(), 'orbit-perf');
mkdirSync(outDir, { recursive: true });
const port = 9341;
const profileDir = mkdtempSync(join(tmpdir(), 'orbit-perf-prof-'));
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const proc = spawn(edgePath, [
  '--headless=new',
  '--disable-gpu-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${profileDir}`,
  `--remote-debugging-port=${port}`,
  '--window-size=1600,1000',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP endpoint not ready');
}

const ws = new WebSocket(await getWsUrl());
await new Promise((r) => (ws.onopen = r));

let seq = 0;
const pending = new Map();
const counters = { candles: 0, tickers: 0 };
let countEnabled = true;
const errors = [];

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  } else if (msg.method === 'Network.requestWillBeSent') {
    const u = msg.params?.request?.url || '';
    if (countEnabled) {
      if (u.includes('/api/v5/market/candles')) counters.candles++;
      if (u.includes('/api/v5/market/tickers')) counters.tickers++;
    }
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
  }
};

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};

await send('Network.enable');
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(4500);

const canvasCount0 = await evalJs(`document.querySelectorAll('.chart-canvas canvas').length`);
const domPanes0 = await evalJs(`(() => {
  // Count separate canvas groups by parent element position (each KLineCharts pane renders its own canvases)
  const canvases = Array.from(document.querySelectorAll('.chart-canvas canvas'));
  const tops = new Set(canvases.map(c => Math.round(c.getBoundingClientRect().top)));
  return { canvasCount: canvases.length, distinctTops: tops.size, tops: Array.from(tops).sort((a,b)=>a-b) };
})()`);
console.log('initial mount candles requests:', counters.candles, 'tickers requests:', counters.tickers);
console.log('initial chart structure:', domPanes0);

// Idle 8s measurement: FPS, max frame gap, K-line HTTP requests, JS heap growth
counters.candles = 0;
const idlePerf = await evalJs(`new Promise(resolve => {
  let frames = 0;
  let maxGap = 0;
  let prev = performance.now();
  const start = prev;
  function tick(now) {
    frames++;
    const gap = now - prev;
    if (gap > maxGap) maxGap = gap;
    prev = now;
    if (now - start < 8000) requestAnimationFrame(tick);
    else resolve({ frames, seconds: (now - start) / 1000, maxFrameGapMs: Math.round(maxGap) });
  }
  requestAnimationFrame(tick);
})`);
await sleep(100);
console.log('8s idle perf:', idlePerf, 'fps:', (idlePerf.frames / idlePerf.seconds).toFixed(1));
console.log('K-line HTTP requests during 8s idle:', counters.candles);

// Timeframe switch test: 15m -> 1H
counters.candles = 0;
await evalJs(`(() => { const b = Array.from(document.querySelectorAll('.bar-btn')).find(x => x.textContent.trim() === '1H'); b && b.click(); return true; })()`);
await sleep(2500);
const afterTf = await evalJs(`(() => {
  const canvases = Array.from(document.querySelectorAll('.chart-canvas canvas'));
  const tops = new Set(canvases.map(c => Math.round(c.getBoundingClientRect().top)));
  return { canvasCount: canvases.length, distinctTops: tops.size };
})()`);
console.log('switch 15m -> 1H candles requests:', counters.candles, 'chart structure:', afterTf);

// Indicator toggle stress test: toggle MACD 4 times on/off, switch main MA -> BOLL -> EMA
for (let i = 0; i < 4; i++) {
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('.bar-btn')).find(x => x.textContent.trim() === 'MACD'); b && b.click(); return true; })()`);
  await sleep(200);
}
await evalJs(`(() => {
  const sel = Array.from(document.querySelectorAll('.chart-toolbar select'))[0];
  if (sel) { sel.value = 'BOLL'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  return true;
})()`);
await sleep(800);

const afterInd = await evalJs(`(() => {
  const canvases = Array.from(document.querySelectorAll('.chart-canvas canvas'));
  const tops = new Set(canvases.map(c => Math.round(c.getBoundingClientRect().top)));
  return { canvasCount: canvases.length, distinctTops: tops.size, tops: Array.from(tops).sort((a,b)=>a-b) };
})()`);
console.log('after 4x MACD toggles + BOLL switch:', afterInd);

// Switch timeframe back to 15m and screenshot
await evalJs(`(() => { const b = Array.from(document.querySelectorAll('.bar-btn')).find(x => x.textContent.trim() === '15m'); b && b.click(); return true; })()`);
await sleep(2200);
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(join(outDir, 'perf-after.png'), Buffer.from(shot.data, 'base64'));
console.log('ERRORS:', errors.length ? errors : 'NONE');

ws.close();
proc.kill('SIGKILL');
process.exit(0);

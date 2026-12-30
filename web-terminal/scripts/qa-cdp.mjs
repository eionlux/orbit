import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const outDir = process.argv[2] || path.join(os.tmpdir(), 'orbit-qa');
fs.mkdirSync(outDir, { recursive: true });
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-edge-'));
const port = 9337;

const child = spawn(edgePath, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  `--remote-debugging-port=${port}`, '--window-size=1600,1000', `--user-data-dir=${profileDir}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {}
    await sleep(300);
  }
  throw new Error('CDP target not found');
}

let ws;
let msgId = 0;
const pending = new Map();
const errors = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(r.data, 'base64'));
  console.log('saved', name);
}

async function navClick(text) {
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('.topnav-btn')).find(x => x.textContent.includes(${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`);
  await sleep(3500);
}

const colorAuditExpr = `(() => {
  const bad = [];
  const els = Array.from(document.querySelectorAll('body *')).slice(0, 3000);
  for (const el of els) {
    const cs = getComputedStyle(el);
    for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
      const v = cs[prop];
      const m = v && v.match(/rgba?\\(([^)]+)\\)/);
      if (!m) continue;
      const parts = m[1].split(/[,\\s\\/]+/).filter(Boolean).map(Number);
      if (parts.length >= 3) {
        const alpha = parts.length >= 4 ? parts[3] : 1;
        if (alpha > 0.05 && (parts[0] !== parts[1] || parts[1] !== parts[2])) {
          bad.push(prop + '=' + v + ' on ' + el.tagName + '.' + String(el.className).slice(0, 40));
        }
      }
    }
  }
  return [...new Set(bad)].slice(0, 20);
})()`;

try {
  const target = await getTarget();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result || {});
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push('EXC: ' + JSON.stringify(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE_ERR: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
    } else if (msg.method === 'Network.responseReceived') {
      const st = msg.params.response?.status;
      const url = msg.params.response?.url || '';
      if (st >= 400 && url.includes('trade.cerecin.xyz')) errors.push(`HTTP_${st}: ${url}`);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

  console.log('navigating to https://trade.cerecin.xyz ...');
  await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
  await sleep(8000);

  console.log('trade page info:', await evalJs(`({ title: document.title, last: document.querySelector('.inst-last')?.textContent, syms: document.querySelectorAll('.sym-row').length, kCanvas: document.querySelectorAll('canvas').length, hOverflow: document.documentElement.scrollWidth > window.innerWidth })`));
  console.log('trade colors non-gray:', await evalJs(colorAuditExpr));
  await shot('01-trade-dark');

  await navClick('行情'); await evalJs('window.scrollTo(0,0)'); await sleep(600);
  console.log('markets info:', await evalJs(`({ rows: document.querySelectorAll('table tbody tr').length, hOverflow: document.documentElement.scrollWidth > window.innerWidth })`));
  console.log('markets non-gray:', await evalJs(colorAuditExpr));
  await shot('02-markets');

  await navClick('持仓');
  await sleep(500);
  await shot('03-positions');

  await navClick('资产');
  await shot('04-assets-locked');

  await navClick('首页');
  await shot('05-home');

  // Open settings via gear button (last ghost button in topbar-right)
  await evalJs(`(() => { const btns = document.querySelectorAll('.topbar-right button'); btns[btns.length - 1].click(); })()`);
  await sleep(1500);
  await shot('06-settings');
  console.log('settings non-gray:', await evalJs(colorAuditExpr));

  // Switch back to trade and toggle light theme
  await navClick('交易终端');
  await evalJs(`(() => { localStorage.setItem('orbit_web_theme', 'light'); document.documentElement.dataset.theme = 'light'; })()`);
  await sleep(1500);
  console.log('light non-gray:', await evalJs(colorAuditExpr));
  await shot('07-trade-light');

  // Mobile overflow check
  await evalJs(`(() => { localStorage.setItem('orbit_web_theme', 'dark'); document.documentElement.dataset.theme = 'dark'; })()`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(1500);
  console.log('mobile overflow check:', await evalJs(`({ w: window.innerWidth, sw: document.documentElement.scrollWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 })`));
  await shot('08-trade-mobile');

  console.log('=== ERRORS COLLECTED ===');
  console.log(errors.length ? errors.slice(0, 30).join('\n') : 'NONE');
} catch (e) {
  console.error('QA script error:', e);
} finally {
  try { ws && ws.close(); } catch {}
  child.kill('SIGKILL');
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
}

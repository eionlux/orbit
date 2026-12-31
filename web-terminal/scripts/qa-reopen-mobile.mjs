import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = 'C:\\Users\\Plus\\AppData\\Local\\Temp\\orbit-login-qa';
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9353;
const profileDir = mkdtempSync(join(tmpdir(), 'orbit-reopen-prof-'));
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const launchEdge = () => spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`,
  '--window-size=1600,1000', 'about:blank',
], { stdio: 'ignore' });

async function getBrowserWs() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      return { pageWs: page.webSocketDebuggerUrl, browserWs: ver.webSocketDebuggerUrl };
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP not ready');
}

let ws, seq, pending;
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
async function connectPage() {
  const urls = await getBrowserWs();
  ws = new WebSocket(urls.pageWs);
  await new Promise((r) => (ws.onopen = r));
  seq = 0; pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  };
  await send('Network.enable');
  await send('Page.enable');
}
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outDir, name), Buffer.from(s.data, 'base64'));
};
async function login() {
  await evalJs(`(() => {
    const setV = (sel, v) => { const el = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    setV('input[name="username"]', ${JSON.stringify(USER)});
    setV('input[name="password"]', ${JSON.stringify(PASS)});
    document.querySelector('.gate-card form button[type="submit"]').click();
  })()`);
  for (let i = 0; i < 30; i++) { await sleep(500); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) return true; }
  return false;
}

let proc = launchEdge();
await connectPage();
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(2500);
console.log('Login success:', await login());
await sleep(1500);

// Graceful browser shutdown via CDP Browser.close on browser websocket
const urls = await getBrowserWs();
const bws = new WebSocket(urls.browserWs);
await new Promise((r) => (bws.onopen = r));
bws.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} }));
await sleep(3500);
try { proc.kill(); } catch {}
ws.close();

console.log('--- Relaunching Edge with same profile after graceful close ---');
proc = launchEdge();
await connectPage();
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(4500);
console.log('Auto logged in after browser close+reopen:', await evalJs(`!document.querySelector('.gate-card') && Boolean(document.querySelector('.topbar'))`));
console.log('API status with persisted cookie:', await evalJs(`fetch('/api/v5/public/time').then(r => r.status)`));

// Mobile check with cleared cookies
await send('Network.clearBrowserCookies');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(3000);
console.log('Mobile fresh session login screen:', await evalJs(`Boolean(document.querySelector('.gate-card'))`));
console.log('Mobile login horizontal overflow px:', await evalJs(`document.documentElement.scrollWidth - window.innerWidth`));
await shot('04-mobile-login.png');

await login();
await sleep(3000);
console.log('Mobile login succeeds:', await evalJs(`Boolean(document.querySelector('.topbar'))`));
console.log('Mobile trade page horizontal overflow px:', await evalJs(`document.documentElement.scrollWidth - window.innerWidth`));
await shot('05-mobile-trade.png');

bws.close();
ws.close();
try { proc.kill(); } catch {}
process.exit(0);

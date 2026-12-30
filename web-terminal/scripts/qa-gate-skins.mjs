import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = process.argv[2] || join(tmpdir(), 'orbit-gate-qa');
mkdirSync(outDir, { recursive: true });
const realPin = process.env.ORBIT_TEST_PIN || '';
if (!realPin) throw new Error('ORBIT_TEST_PIN env required');

const port = 9347;
const profileDir = mkdtempSync(join(tmpdir(), 'orbit-gate-prof-'));
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const proc = spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`,
  '--window-size=1600,1000', 'about:blank',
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
  throw new Error('CDP not ready');
}

const ws = new WebSocket(await getWsUrl());
await new Promise((r) => (ws.onopen = r));

let seq = 0;
const pending = new Map();
const apiCallsBeforeUnlock = [];
const errors = [];
let unlockedPhase = false;

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method === 'Network.requestWillBeSent') {
    const u = msg.params?.request?.url || '';
    if (!unlockedPhase && u.includes('/api/v5/')) apiCallsBeforeUnlock.push(u);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    const txt = (msg.params.args || []).map((a) => a.value || a.description || '').join(' ');
    // Ignore expected 403 from our deliberate direct API check & intentional wrong pin
    if (!txt.includes('status of 403') && !txt.includes('status of 401')) errors.push('console.error: ' + txt);
  }
};

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};

const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outDir, name), Buffer.from(s.data, 'base64'));
};

await send('Network.enable');
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(3000);

console.log('1. Gate screen visible:', await evalJs(`Boolean(document.querySelector('.gate-card'))`));
console.log('   API calls fired before unlock:', apiCallsBeforeUnlock.length, apiCallsBeforeUnlock);
console.log('   Direct unauthenticated fetch from page:', await evalJs(`fetch('/api/v5/public/time').then(async r => ({ status: r.status, body: await r.json() }))`));
await shot('01-gate-dark.png');

// Wrong pin once
await evalJs(`(() => {
  const input = document.querySelector('.gate-input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '1234567890');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(150);
await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
await sleep(1500);
console.log('2. Wrong pin feedback:', await evalJs(`document.querySelector('.gate-card .error-banner')?.textContent || 'NONE'`));
await shot('02-gate-wrong-pin.png');

// Correct pin unlock
await evalJs(`(() => {
  const input = document.querySelector('.gate-input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(realPin)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(150);
await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
await sleep(6500);
unlockedPhase = true;

console.log('3. After unlock topbar present:', await evalJs(`Boolean(document.querySelector('.topbar'))`));
console.log('   WS badge:', await evalJs(`document.querySelector('.ws-badge')?.textContent || ''`));
console.log('   K-line canvases:', await evalJs(`document.querySelectorAll('.chart-canvas canvas').length`));
console.log('   Theme color tokens:', await evalJs(`({ theme: document.documentElement.dataset.theme, up: getComputedStyle(document.documentElement).getPropertyValue('--up').trim(), down: getComputedStyle(document.documentElement).getPropertyValue('--down').trim() })`));
await shot('03-trade-dark-skin.png');

// Switch to white skin (light theme)
await evalJs(`(() => {
  const btn = Array.from(document.querySelectorAll('.topbar-right button')).find(b => b.title && b.title.includes('白色皮肤'));
  btn && btn.click(); return Boolean(btn);
})()`);
await sleep(1200);
console.log('4. After toggle to white skin:', await evalJs(`({ theme: document.documentElement.dataset.theme, up: getComputedStyle(document.documentElement).getPropertyValue('--up').trim() })`));
await shot('04-trade-white-skin.png');

// Click "锁定访问"
await evalJs(`(() => {
  const btn = Array.from(document.querySelectorAll('.topbar-right button')).find(b => b.textContent.includes('锁定访问'));
  btn && btn.click(); return Boolean(btn);
})()`);
await sleep(1500);
console.log('5. After lock-access click gate screen back:', await evalJs(`Boolean(document.querySelector('.gate-card'))`));
console.log('   Direct API fetch AFTER lock:', await evalJs(`fetch('/api/v5/public/time').then(async r => ({ status: r.status, body: await r.json() }))`));

// Unlock again
await evalJs(`(() => {
  const input = document.querySelector('.gate-input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(realPin)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(150);
await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
await sleep(3000);
console.log('6. Re-unlock works, API status:', await evalJs(`fetch('/api/v5/public/time').then(r => r.status)`));

console.log('ERRORS:', errors.length ? errors : 'NONE');

ws.close();
proc.kill('SIGKILL');
process.exit(0);

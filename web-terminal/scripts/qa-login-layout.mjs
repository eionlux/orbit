import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = process.argv[2] || join(tmpdir(), 'orbit-login-qa');
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
if (!USER || !PASS) throw new Error('ORBIT_TEST_USER and ORBIT_TEST_PASS required');

const port = 9351;
const profileDir = mkdtempSync(join(tmpdir(), 'orbit-login-prof-'));
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launchEdge() {
  return spawn(edgePath, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`,
    '--window-size=1600,1000', 'about:blank',
  ], { stdio: 'ignore' });
}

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

let ws, seq, pending, errors;

async function connectCdp() {
  ws = new WebSocket(await getWsUrl());
  await new Promise((r) => (ws.onopen = r));
  seq = 0; pending = new Map(); errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const txt = (msg.params.args || []).map((a) => a.value || a.description || '').join(' ');
      if (!txt.includes('status of 403') && !txt.includes('status of 401')) errors.push('console.error: ' + txt);
    }
  };
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
}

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

async function typeInto(sel, value) {
  await evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function dragSelector(sel, dx, dy) {
  const rect = await evalJs(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 12; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + (dx * i) / 12, y: rect.y + (dy * i) / 12, button: 'left', buttons: 1 });
    await sleep(16);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + dx, y: rect.y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(250);
}

const colWidthsExpr = `(() => { const g = document.querySelector('.terminal-grid'); if (!g) return []; return getComputedStyle(g).gridTemplateColumns.split(' ').map(v => Math.round(parseFloat(v))); })()`;

let proc = launchEdge();
await connectCdp();

await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(3000);

console.log('=== 1. Unauthenticated landing & domain tamper tests ===');
console.log('Login card shown:', await evalJs(`Boolean(document.querySelector('.gate-card')) && document.querySelector('.gate-card').textContent.includes('登录安全终端')`));
console.log('Direct API fetch without login:', await evalJs(`fetch('/api/v5/public/time').then(r => r.status)`));
console.log('PUT / (try overwrite index):', await evalJs(`fetch('/', {method:'PUT', body:'pwned_by_qa'}).then(r => r.status)`));
console.log('POST /index.html (try modify):', await evalJs(`fetch('/index.html', {method:'POST', body:'pwned_by_qa'}).then(r => r.status)`));
console.log('POST /orbit-gate/setpass (try change password via HTTP):', await evalJs(`fetch('/orbit-gate/setpass', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'}).then(r => r.status)`));
console.log('GET /.git/config (dotfile block):', await evalJs(`fetch('/.git/config').then(r => r.status)`));
console.log('Index unchanged (no pwned string):', await evalJs(`fetch('/').then(r=>r.text()).then(t => !t.includes('pwned_by_qa'))`));
await shot('01-login-dark.png');

console.log('=== 2. Wrong password feedback ===');
await typeInto('input[name="username"]', USER);
await typeInto('input[name="password"]', 'WrongPassword!12345');
await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
await sleep(3000);
console.log('Wrong password message:', await evalJs(`document.querySelector('.gate-card .error-banner')?.textContent || 'NONE'`));

console.log('=== 3. Real login & 30-day HttpOnly cookie ===');
await typeInto('input[name="username"]', USER);
await typeInto('input[name="password"]', PASS);
await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
for (let i = 0; i < 20; i++) { await sleep(500); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) break; }
await sleep(4500);
const cookies = await send('Network.getAllCookies');
const gateCookie = cookies.cookies.find((c) => c.name === 'orbit_gate');
console.log('Logged in topbar:', await evalJs(`Boolean(document.querySelector('.topbar'))`));
console.log('WS status:', await evalJs(`document.querySelector('.ws-badge')?.textContent || ''`));
console.log('Cookie flags:', gateCookie ? { httpOnly: gateCookie.httpOnly, secure: gateCookie.secure, sameSite: gateCookie.sameSite, session: gateCookie.session, daysRemaining: Math.round((gateCookie.expires - Date.now()/1000)/86400*10)/10 } : null);
await shot('02-logged-in-dark.png');

console.log('=== 4. Drag borders to resize panels ===');
console.log('Initial columns:', await evalJs(colWidthsExpr), 'bottomH:', await evalJs(`document.querySelector('.bottom-panel').getBoundingClientRect().height`));
await dragSelector('.resizer-syms', 80, 0);     // widen left sidebar by 80
await dragSelector('.resizer-ticket', -50, 0);  // widen right ticket by 50
await dragSelector('.row-resizer', 0, -70);     // grow bottom panel up by 70
console.log('After drag columns:', await evalJs(colWidthsExpr), 'bottomH:', await evalJs(`document.querySelector('.bottom-panel').getBoundingClientRect().height`));
await sleep(600);
await shot('03-resized-layout.png');

await send('Page.reload');
await sleep(4500);
console.log('After reload still logged in:', await evalJs(`Boolean(document.querySelector('.topbar')) && !document.querySelector('.gate-card')`));
console.log('After reload columns persisted:', await evalJs(colWidthsExpr), 'bottomH:', await evalJs(`document.querySelector('.bottom-panel').getBoundingClientRect().height`));

console.log('=== 5. Full browser close & reopen (disk cookie persistence) ===');
const verInfo = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const bws = new WebSocket(verInfo.webSocketDebuggerUrl);
await new Promise((r) => (bws.onopen = r));
bws.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} }));
await sleep(3500);
try { ws.close(); } catch {}
try { proc.kill(); } catch {}
proc = launchEdge();
await connectCdp();
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(5000);
console.log('Reopened browser -> auto logged in (no login card):', await evalJs(`!document.querySelector('.gate-card') && Boolean(document.querySelector('.topbar'))`));
console.log('Reopened browser -> API accessible with saved session:', await evalJs(`fetch('/api/v5/public/time').then(r => r.status)`));
console.log('Reopened browser -> saved columns still active:', await evalJs(colWidthsExpr));

console.log('=== 6. Mobile viewport login enforcement & overflow ===');
await send('Network.clearBrowserCookies');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(3500);
console.log('Mobile fresh session -> login screen required:', await evalJs(`Boolean(document.querySelector('.gate-card'))`));
console.log('Mobile login screen horizontal overflow px:', await evalJs(`document.documentElement.scrollWidth - window.innerWidth`));
await shot('04-mobile-login.png');
try { bws.close(); } catch {}

console.log('=== Console/Runtime errors ===');
console.log(errors.length ? errors : 'NONE');

ws.close();
proc.kill('SIGKILL');
process.exit(0);

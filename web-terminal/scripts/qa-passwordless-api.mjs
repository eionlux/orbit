import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = 'C:\\Users\\Plus\\AppData\\Local\\Temp\\orbit-nopw-qa';
mkdirSync(outDir, { recursive: true });
const USER = process.env.ORBIT_TEST_USER || '';
const PASS = process.env.ORBIT_TEST_PASS || '';
const port = 9355;
const profileDir = mkdtempSync(join(tmpdir(), 'orbit-nopw-prof-'));
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const launchEdge = () => spawn(edgePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`,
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

let ws, seq, pending, errors;
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

async function connectPage() {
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
    }
  };
  await send('Runtime.enable');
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
async function setVal(sel, value) {
  await evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}
async function siteLogin() {
  for (let i = 0; i < 10; i++) { if (await evalJs(`Boolean(document.querySelector('.gate-card'))`)) break; await sleep(400); }
  if (await evalJs(`Boolean(document.querySelector('.gate-card'))`)) {
    await setVal('input[name="username"]', USER);
    await setVal('input[name="password"]', PASS);
    await evalJs(`document.querySelector('.gate-card form button[type="submit"]').click()`);
  }
  for (let i = 0; i < 20; i++) { await sleep(500); if (await evalJs(`Boolean(document.querySelector('.topbar'))`)) return true; }
  return false;
}
async function gotoSettings() {
  await evalJs(`(() => { const b = document.querySelector('button[title="API 与系统设置"]'); b.click(); return true; })()`);
  await sleep(800);
}

let proc = launchEdge();
await connectPage();
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'https://trade.cerecin.xyz' });
await sleep(2500);
console.log('1. Site login:', await siteLogin());

await gotoSettings();
console.log('=== 2. Settings add-API form has NO master password ===');
console.log('Page text has 本地加密主密码:', await evalJs(`document.body.innerText.includes('本地加密主密码')`));
console.log('Page text has 解锁保险库:', await evalJs(`document.body.innerText.includes('解锁保险库')`));
console.log('Password inputs count (expect 2: Secret + Passphrase):', await evalJs(`document.querySelectorAll('form input[type="password"]').length`));

await setVal('form input[placeholder*="主账户"]', '测试免密账户');
await setVal('input[placeholder*="xxxxxxxx"]', 'abcd1234-test-apikey');
await setVal('input[autocomplete="new-password"][spellcheck="false"]', 'secret-value-987654321');
const passInputs = `Array.from(document.querySelectorAll('form input[type="password"]'))`;
await evalJs(`(() => { const el = ${passInputs}[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'passphrase-555'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(200);
await evalJs(`(() => { Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('保存并立即使用')).click(); })()`);
await sleep(2500);

console.log('=== 3. Saved & immediately active, ciphertext encrypted ===');
console.log('Profile meta kdfIter (0 = device key):', await evalJs(`JSON.parse(localStorage.getItem('orbit_web_profiles_v1'))[0].kdfIter`));
console.log('Ciphertext contains NO plaintext secret:', await evalJs(`!localStorage.getItem('orbit_web_profiles_v1').includes('secret-value-987654321')`));
console.log('Topbar dropdown shows account:', await evalJs(`Array.from(document.querySelectorAll('.topbar select option')).map(o => o.textContent)`));

await shot('01-settings-passwordless.png');

await send('Page.reload');
await sleep(4000);
console.log('=== 4. After page reload: auto-active without password ===');
console.log('Auto-active account option selected:', await evalJs(`document.querySelector('.topbar select')?.options[document.querySelector('.topbar select').selectedIndex]?.textContent`));
console.log('Any modal asking password present:', await evalJs(`Boolean(document.querySelector('.modal-overlay, .modal-mask'))`));

console.log('=== 5. Legacy master-password profile one-time migration ===');
await evalJs(`(async () => {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const km = await crypto.subtle.importKey('raw', enc.encode('MyOldMasterPassword'), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name:'PBKDF2', salt, iterations:250000, hash:'SHA-256' }, km, { name:'AES-CBC', length:256 }, false, ['encrypt']);
  const pt = enc.encode(JSON.stringify({ label:'旧主密码账户', apiKey:'legacy-key-777', secret:'legacy-secret-888', passphrase:'legacy-pass-999', demoTrading:false }));
  const ct = await crypto.subtle.encrypt({ name:'AES-CBC', iv }, key, pt);
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const list = JSON.parse(localStorage.getItem('orbit_web_profiles_v1'));
  list.push({ id: crypto.randomUUID(), label:'旧主密码账户', keyHint:'lega…l777', demoTrading:false, ciphertext:b64(ct), iv:b64(iv), kdfSalt:b64(salt), kdfIter:250000, createdAt:Date.now() });
  localStorage.setItem('orbit_web_profiles_v1', JSON.stringify(list));
})()`);
await send('Page.reload');
await sleep(4000);
await gotoSettings();
console.log('Migration card appears for legacy account:', await evalJs(`document.body.innerText.includes('一次性迁移为免密账户')`));
console.log('New account still works without password while legacy pending:', await evalJs(`document.querySelector('.topbar select')?.value !== ''`));

await setVal('input[placeholder="输入旧版加密主密码"]', 'MyOldMasterPassword');
await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('一次性迁移为免密账户')).click()`);
await sleep(3000);
console.log('After migration, all profiles are device-key (kdfIter=0):', await evalJs(`JSON.parse(localStorage.getItem('orbit_web_profiles_v1')).every(p => p.kdfIter === 0)`));
console.log('Topbar dropdown now lists BOTH accounts:', await evalJs(`Array.from(document.querySelectorAll('.topbar select option')).map(o => o.textContent)`));
await shot('02-after-migration.png');

console.log('Unhandled runtime exceptions:', errors.length ? errors : 'NONE');
ws.close();
proc.kill('SIGKILL');
process.exit(0);

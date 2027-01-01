/**
 * Local API credential storage using Web Crypto (AES-256-CBC) with a per-device key.
 * - No master password required: a random 256-bit device key is generated once per browser
 *   and used to encrypt credentials stored in localStorage.
 * - Access to this browser storage is protected by the server-side superadmin login gate.
 * - Secrets are never logged to console, never sent to our server; OKX HMAC signs locally.
 * - Legacy PBKDF2 master-password records (kdfIter > 0) remain supported only for one-time migration.
 */
import { ApiCredential, StoredProfileMeta } from '../types';

const LS_PROFILES = 'orbit_web_profiles_v1';
const LS_DEVICE_KEY = 'orbit_device_aes_key_v1';
export const KDF_ITERATIONS = 250000;

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

async function deriveLegacyKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-CBC', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function getDeviceKey(): Promise<CryptoKey> {
  let rawB64 = localStorage.getItem(LS_DEVICE_KEY);
  if (!rawB64) {
    const raw = randomBytes(32);
    rawB64 = toB64(raw);
    localStorage.setItem(LS_DEVICE_KEY, rawB64);
  }
  return crypto.subtle.importKey(
    'raw',
    fromB64(rawB64) as BufferSource,
    { name: 'AES-CBC' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function isDeviceProfile(p: StoredProfileMeta): boolean {
  return Number(p.kdfIter) === 0;
}

export async function encryptCredentialDevice(
  cred: ApiCredential,
  meta?: { id?: string },
): Promise<Pick<StoredProfileMeta, 'id' | 'ciphertext' | 'iv' | 'kdfSalt' | 'kdfIter'>> {
  const key = await getDeviceKey();
  const iv = randomBytes(16);
  const plain = new TextEncoder().encode(JSON.stringify(cred));
  const ct = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: iv as BufferSource }, key, plain as BufferSource);
  return {
    id: meta?.id || crypto.randomUUID(),
    ciphertext: toB64(ct),
    iv: toB64(iv),
    kdfSalt: '',
    kdfIter: 0,
  };
}

export async function decryptCredentialDevice(profile: StoredProfileMeta): Promise<ApiCredential> {
  if (!isDeviceProfile(profile)) throw new Error('非免密设备密钥格式');
  const key = await getDeviceKey();
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: fromB64(profile.iv) as BufferSource },
      key,
      fromB64(profile.ciphertext) as BufferSource,
    );
    const obj = JSON.parse(new TextDecoder().decode(pt)) as ApiCredential;
    if (!obj || !obj.apiKey || !obj.secret || obj.passphrase === undefined) throw new Error('bad payload');
    return obj;
  } catch {
    throw new Error('本地密文解密失败');
  }
}

/** Legacy master-password decryption — kept ONLY for one-time migration of old vaults */
export async function decryptCredentialLegacy(profile: StoredProfileMeta, password: string): Promise<ApiCredential> {
  const salt = fromB64(profile.kdfSalt);
  const key = await deriveLegacyKey(password, salt, profile.kdfIter || KDF_ITERATIONS);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: fromB64(profile.iv) as BufferSource },
      key,
      fromB64(profile.ciphertext) as BufferSource,
    );
    const obj = JSON.parse(new TextDecoder().decode(pt)) as ApiCredential;
    if (!obj || !obj.apiKey || !obj.secret || obj.passphrase === undefined) throw new Error('bad payload');
    return obj;
  } catch {
    throw new Error('旧主密码错误或密文已损坏');
  }
}

export function loadProfiles(): StoredProfileMeta[] {
  try {
    const raw = localStorage.getItem(LS_PROFILES);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveProfiles(list: StoredProfileMeta[]): void {
  localStorage.setItem(LS_PROFILES, JSON.stringify(list));
}

export function maskKeyHint(apiKey: string): string {
  if (!apiKey) return '';
  if (apiKey.length <= 8) return apiKey.slice(0, 3) + '****';
  return apiKey.slice(0, 4) + '…' + apiKey.slice(-4);
}

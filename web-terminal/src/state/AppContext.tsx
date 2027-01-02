import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccountConfig, AccountSnapshot, AlgoOrder, ApiCredential, Fill, FundingBalance,
  Instrument, OrderRec, PageKey, Position, StoredProfileMeta, ThemeMode, Ticker,
} from '../types';
import { decryptCredentialDevice, decryptCredentialLegacy, encryptCredentialDevice, isDeviceProfile, loadProfiles, maskKeyHint, saveProfiles } from '../lib/crypto';
import { pubGet, privGet } from '../lib/okxClient';
import { okxWs } from '../lib/wsClient';

const LS_ACTIVE_PROFILE = 'orbit_active_profile_id';
const LS_WATCH = 'orbit_web_watchlist';
const LS_THEME = 'orbit_web_theme';

const dNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function normalizePosition(j: any): Position {
  const margin0 = dNum(j['margin']);
  const imr = dNum(j['imr']);
  const notional = dNum(j['notionalUsd']);
  const lever = dNum(j['lever']);
  const margin = margin0 > 0 ? margin0 : imr > 0 ? imr : notional > 0 && lever > 0 ? notional / lever : 0;
  return {
    instId: String(j['instId'] ?? ''),
    instType: String(j['instType'] ?? 'SWAP'),
    posSide: String(j['posSide'] ?? 'net'),
    pos: dNum(j['pos']),
    avgPx: dNum(j['avgPx']),
    markPx: dNum(j['markPx']),
    liqPx: dNum(j['liqPx']),
    upl: dNum(j['upl']),
    uplRatio: dNum(j['uplRatio']),
    lever,
    margin,
    mgnMode: String(j['mgnMode'] ?? ''),
    notionalUsd: Math.abs(notional),
  };
}

export function normalizeTicker(j: any): Ticker {
  return {
    instId: String(j['instId'] ?? ''),
    last: dNum(j['last']),
    lastSz: dNum(j['lastSz']),
    askPx: dNum(j['askPx']),
    bidPx: dNum(j['bidPx']),
    open24h: dNum(j['open24h']),
    high24h: dNum(j['high24h']),
    low24h: dNum(j['low24h']),
    vol24h: dNum(j['vol24h']),
    volCcy24h: dNum(j['volCcy24h']),
    sodUtc8: dNum(j['sodUtc8']),
    ts: dNum(j['ts']),
  };
}

export interface ConfirmOptions {
  title: string;
  lines?: Array<string | [string, string]>;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  riskNote?: string;
  riskCheckbox?: string;
}

interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface AppContextValue {
  gateState: 'checking' | 'locked' | 'unlocked';
  gateUnlock: (username: string, password: string) => Promise<void>;
  gateLock: () => Promise<void>;
  theme: ThemeMode;
  toggleTheme: () => void;
  page: PageKey;
  navigate: (page: PageKey, opts?: { instId?: string; tab?: string }) => void;
  selectedInstId: string;
  setSelectedInstId: (id: string, syncType?: boolean) => void;
  selectedType: 'SPOT' | 'SWAP';
  setSelectedType: (t: 'SPOT' | 'SWAP') => void;
  pageParam: string | null;
  clearPageParam: () => void;

  instruments: Record<string, Instrument>;
  instrumentsReady: boolean;
  tickers: Record<string, Ticker>;
  markPrices: Record<string, number>;
  tickersLoading: boolean;
  tickersError: string | null;
  refreshTickers: () => Promise<void>;
  wsConnected: boolean;
  watchlist: string[];
  toggleWatch: (instId: string) => void;

  profiles: StoredProfileMeta[];
  unlocked: Record<string, ApiCredential>;
  activeProfileId: string | null;
  activeCred: ApiCredential | null;
  activeLabel: string;
  legacyLockedCount: number;
  migrateLegacyProfiles: (oldPassword: string) => Promise<number>;
  saveProfile: (cred: ApiCredential) => Promise<StoredProfileMeta>;
  removeProfile: (id: string) => void;
  setActiveProfile: (id: string) => void;

  config: AccountConfig | null;
  account: AccountSnapshot | null;
  positions: Position[];
  pendingOrders: OrderRec[];
  pendingAlgos: AlgoOrder[];
  historyOrders: OrderRec[];
  historyLoading: boolean;
  historyError: string | null;
  loadHistory: () => Promise<void>;
  fills: Fill[];
  fillsLoading: boolean;
  loadFills: (instId?: string) => Promise<void>;
  funding: FundingBalance[];
  fundingLoading: boolean;
  loadFunding: () => Promise<void>;
  accountReady: boolean;
  accountError: string | null;
  accountLoading: boolean;
  refreshAccount: (force?: boolean) => Promise<void>;
  refreshAlgos: () => Promise<void>;
  algosError: string | null;

  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
  toasts: ToastItem[];
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
  confirmState: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  closeConfirm: (ok: boolean) => void;
  spotBalanceMap: Record<string, number>;
  marginCcyAvail: Record<string, number>;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}

const K_BAR_LIST: Array<{ bar: string; label: string }> = [
  { bar: '1m', label: '1m' }, { bar: '3m', label: '3m' }, { bar: '5m', label: '5m' },
  { bar: '15m', label: '15m' }, { bar: '30m', label: '30m' }, { bar: '1H', label: '1H' },
  { bar: '2H', label: '2H' }, { bar: '4H', label: '4H' }, { bar: '6H', label: '6H' },
  { bar: '12H', label: '12H' }, { bar: '1D', label: '1D' }, { bar: '1W', label: '1W' },
  { bar: '1M', label: '1M' },
];
export { K_BAR_LIST };

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [gateState, setGateState] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem(LS_THEME) === 'light' ? 'light' : 'dark'));
  const [page, setPage] = useState<PageKey>('trade');
  const [selectedInstId, setSelectedInstIdState] = useState<string>(() => localStorage.getItem('orbit_web_last_inst') || 'BTC-USDT');
  const [selectedType, setSelectedTypeState] = useState<'SPOT' | 'SWAP'>('SPOT');
  const [pageParam, setPageParam] = useState<string | null>(null);

  const [instruments, setInstruments] = useState<Record<string, Instrument>>({});
  const [instrumentsReady, setInstrumentsReady] = useState(false);
  const [tickers, setTickers] = useState<Record<string, Ticker>>({});
  const [markPrices, setMarkPrices] = useState<Record<string, number>>({});
  const [tickersLoading, setTickersLoading] = useState(true);
  const [tickersError, setTickersError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(LS_WATCH);
      const arr = raw ? JSON.parse(raw) : null;
      return Array.isArray(arr) && arr.length ? arr : ['BTC-USDT', 'ETH-USDT', 'SOL-USDT'];
    } catch {
      return ['BTC-USDT', 'ETH-USDT', 'SOL-USDT'];
    }
  });

  const [profiles, setProfiles] = useState<StoredProfileMeta[]>(() => loadProfiles());
  const [unlocked, setUnlocked] = useState<Record<string, ApiCredential>>({});
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() => localStorage.getItem(LS_ACTIVE_PROFILE));

  useEffect(() => {
    if (activeProfileId) localStorage.setItem(LS_ACTIVE_PROFILE, activeProfileId);
    else localStorage.removeItem(LS_ACTIVE_PROFILE);
  }, [activeProfileId]);

  const [config, setConfig] = useState<AccountConfig | null>(null);
  const [account, setAccount] = useState<AccountSnapshot | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [pendingOrders, setPendingOrders] = useState<OrderRec[]>([]);
  const [pendingAlgos, setPendingAlgos] = useState<AlgoOrder[]>([]);
  const [algosError, setAlgosError] = useState<string | null>(null);
  const [historyOrders, setHistoryOrders] = useState<OrderRec[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [fills, setFills] = useState<Fill[]>([]);
  const [fillsLoading, setFillsLoading] = useState(false);
  const [funding, setFunding] = useState<FundingBalance[]>([]);
  const [fundingLoading, setFundingLoading] = useState(false);
  const [accountReady, setAccountReady] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const activeCred = activeProfileId && unlocked[activeProfileId] ? unlocked[activeProfileId] : null;
  const activeLabel = activeProfileId && unlocked[activeProfileId]
    ? unlocked[activeProfileId].label
    : profiles.find((p) => p.id === activeProfileId)?.label || '';
  const activeCredRef = useRef<ApiCredential | null>(activeCred);
  activeCredRef.current = activeCred;
  const lastAcctFetchRef = useRef(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(LS_THEME, theme);
  }, [theme]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-4), { id, kind, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), kind === 'error' ? 6500 : 4000);
  }, []);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  const navigate = useCallback((p: PageKey, opts?: { instId?: string; tab?: string }) => {
    if (opts?.instId) {
      setSelectedInstIdState(opts.instId);
      localStorage.setItem('orbit_web_last_inst', opts.instId);
      if (opts.instId.endsWith('-SWAP')) setSelectedTypeState('SWAP');
      else setSelectedTypeState('SPOT');
    }
    setPageParam(opts?.tab ?? null);
    setPage(p);
  }, []);

  const clearPageParam = useCallback(() => setPageParam(null), []);

  const setSelectedInstId = useCallback((id: string, syncType = true) => {
    setSelectedInstIdState(id);
    localStorage.setItem('orbit_web_last_inst', id);
    if (syncType) setSelectedTypeState(id.endsWith('-SWAP') ? 'SWAP' : 'SPOT');
  }, []);

  const setSelectedType = useCallback((t: 'SPOT' | 'SWAP') => {
    setSelectedTypeState(t);
  }, []);

  const toggleWatch = useCallback((instId: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(instId) ? prev.filter((x) => x !== instId) : [...prev, instId];
      localStorage.setItem(LS_WATCH, JSON.stringify(next));
      return next;
    });
  }, []);

  // Load public instruments (SPOT + SWAP) only after gate unlock
  useEffect(() => {
    if (gateState !== 'unlocked') return;
    let cancelled = false;
    (async () => {
      try {
        const [spot, swap] = await Promise.all([
          pubGet<any>('/api/v5/public/instruments', { instType: 'SPOT' }),
          pubGet<any>('/api/v5/public/instruments', { instType: 'SWAP' }),
        ]);
        if (cancelled) return;
        const map: Record<string, Instrument> = {};
        const ingest = (list: any[], type: 'SPOT' | 'SWAP') => {
          for (const raw of list) {
            if (!raw || (raw.state !== 'live' && raw.state !== 'preopen')) continue;
            const instId = String(raw.instId || '');
            if (!instId) continue;
            const tickSz = String(raw.tickSz || '0.01');
            const lotSz = String(raw.lotSz || '0.0001');
            const parts = instId.split('-');
            const ctVal = Number(raw.ctVal || 0);
            const ctMult = Number(raw.ctMult || 1);
            const quote = String(raw.quoteCcy || parts[1] || 'USDT');
            map[instId] = {
              instId,
              instType: type,
              baseCcy: String(raw.baseCcy || parts[0]),
              quoteCcy: quote,
              base: String(raw.baseCcy || parts[0] || ''),
              quote,
              settle: String(raw.settleCcy || quote),
              tickSz,
              lotSz,
              minSz: String(raw.minSz || lotSz),
              ctVal: String(raw.ctVal || ''),
              ctMult: String(raw.ctMult || ''),
              ctValCcy: String(raw.ctValCcy || ''),
              state: String(raw.state || ''),
              contractValue: Number.isFinite(ctVal) ? ctVal * (Number.isFinite(ctMult) && ctMult > 0 ? ctMult : 1) : 0,
              maxLever: Number(raw.lever) > 0 ? Number(raw.lever) : 100,
              priceDecimals: Math.max(0, (tickSz.split('.')[1] || '').length),
              sizeDecimals: Math.max(0, (lotSz.split('.')[1] || '').length),
            };
          }
        };
        ingest(spot, 'SPOT');
        ingest(swap, 'SWAP');
        setInstruments(map);
        setInstrumentsReady(true);
      } catch (e) {
        if (!cancelled && (e as any)?.code !== 'GATE_LOCKED') setTickersError(e instanceof Error ? e.message : '交易对信息加载失败');
      }
    })();
    return () => { cancelled = true; };
  }, [gateState]);

  const refreshTickers = useCallback(async () => {
    try {
      const [s, w] = await Promise.all([
        pubGet<any>('/api/v5/market/tickers', { instType: 'SPOT' }),
        pubGet<any>('/api/v5/market/tickers', { instType: 'SWAP' }),
      ]);
      const merged: Record<string, Ticker> = {};
      for (const r of [...s, ...w]) {
        const t = normalizeTicker(r);
        if (t.instId) merged[t.instId] = t;
      }
      setTickers(merged);
      setTickersError(null);
    } catch (e) {
      if ((e as any)?.code !== 'GATE_LOCKED') setTickersError(e instanceof Error ? e.message : '行情拉取失败');
    } finally {
      setTickersLoading(false);
    }
  }, []);

  // Tickers: REST full refresh every 4s + WS realtime push for selected instrument (only after gate unlock)
  useEffect(() => {
    if (gateState !== 'unlocked') return;
    refreshTickers();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshTickers();
    }, 4000);
    return () => clearInterval(timer);
  }, [refreshTickers, gateState]);

  useEffect(() => okxWs.onConnectionChange(setWsConnected), []);

  useEffect(() => {
    if (gateState !== 'unlocked' || !selectedInstId) return;
    // Buffer high-frequency WS ticker frames and flush into React state at most once per 300ms
    // so the whole page does not re-render 10-30 times per second.
    const buf: Record<string, Ticker> = {};
    let timer: number | null = null;
    const flush = () => {
      timer = null;
      const keys = Object.keys(buf);
      if (keys.length === 0) return;
      const batch: Record<string, Ticker> = {};
      for (const k of keys) { batch[k] = buf[k]; delete buf[k]; }
      setTickers((prev) => ({ ...prev, ...batch }));
    };
    const unsub = okxWs.subscribe('tickers', selectedInstId, (_arg, data) => {
      const t = normalizeTicker(data[0]);
      if (!t.instId) return;
      buf[t.instId] = t;
      if (timer === null) timer = window.setTimeout(flush, 300);
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [selectedInstId, gateState]);

  // Mark prices for SWAP positions / ticker bar (refresh every 6s)
  useEffect(() => {
    if (gateState !== 'unlocked') return;
    let cancelled = false;
    const grab = async () => {
      try {
        const rows = await pubGet<any>('/api/v5/public/mark-price', { instType: 'SWAP' });
        if (cancelled) return;
        const m: Record<string, number> = {};
        for (const r of rows) m[String(r.instId)] = dNum(r.markPx);
        setMarkPrices(m);
      } catch { /* non-fatal */ }
    };
    grab();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') grab();
    }, 6000);
    return () => { cancelled = true; clearInterval(t); };
  }, [gateState]);

  // Clear in-memory decrypted credentials (used on site logout / lock)
  const wipeUnlocked = useCallback(() => {
    setUnlocked((prev) => {
      for (const k of Object.keys(prev)) {
        prev[k].apiKey = '';
        prev[k].secret = '';
        prev[k].passphrase = '';
      }
      return {};
    });
  }, []);

  // ---- Superadmin login gate lifecycle ----
  const handleGateLockedExternal = useCallback(() => {
    setGateState((cur) => {
      if (cur === 'locked') return cur;
      wipeUnlocked();
      setAccountReady(false);
      setAccountError(null);
      setTickers({});
      return 'locked';
    });
  }, [wipeUnlocked]);

  useEffect(() => {
    let cancelled = false;
    fetch('/orbit-gate/status', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setGateState(j?.unlocked ? 'unlocked' : 'locked'); })
      .catch(() => { if (!cancelled) setGateState('locked'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    window.addEventListener('orbit:gate-locked', handleGateLockedExternal);
    // Keep sliding session cookie fresh and detect expiry every 4 minutes
    const t = window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || gateState !== 'unlocked') return;
      try {
        const r = await fetch('/orbit-gate/status', { credentials: 'same-origin', cache: 'no-store' });
        const j = await r.json();
        if (!j?.unlocked) handleGateLockedExternal();
      } catch { /* transient network hiccup: ignore */ }
    }, 4 * 60 * 1000);
    return () => {
      window.removeEventListener('orbit:gate-locked', handleGateLockedExternal);
      window.clearInterval(t);
    };
  }, [handleGateLockedExternal, gateState]);

  const gateUnlock = useCallback(async (username: string, password: string) => {
    const r = await fetch('/orbit-gate/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) {
      const err = new Error(j?.msg || '登录失败') as Error & { retryAfter?: number };
      if (j?.retryAfter && !j.busy) err.retryAfter = Number(j.retryAfter);
      throw err;
    }
    setGateState('unlocked');
  }, []);

  const gateLock = useCallback(async () => {
    try {
      await fetch('/orbit-gate/logout', { method: 'POST', credentials: 'same-origin' });
    } catch { /* still lock locally even if network fails */ }
    wipeUnlocked();
    setAccountReady(false);
    setAccountError(null);
    setAccount(null);
    setPositions([]);
    setPendingOrders([]);
    setTickers({});
    setGateState('locked');
  }, [wipeUnlocked]);

  // Auto-decrypt all device-key profiles whenever logged in — zero master-password prompt
  useEffect(() => {
    if (gateState !== 'unlocked') return;
    let cancelled = false;
    (async () => {
      const decrypted: Record<string, ApiCredential> = {};
      for (const p of profiles) {
        if (!isDeviceProfile(p)) continue;
        try { decrypted[p.id] = await decryptCredentialDevice(p); } catch { /* skip broken ciphertext */ }
      }
      if (cancelled) return;
      setUnlocked((prev) => {
        const merged: Record<string, ApiCredential> = {};
        // Keep currently unlocked non-device entries (e.g. just-migrated) only if still in profiles
        for (const p of profiles) {
          if (prev[p.id]) merged[p.id] = prev[p.id];
        }
        for (const [k, v] of Object.entries(decrypted)) {
          if (merged[k] && merged[k] !== v) { merged[k].secret = ''; merged[k].apiKey = ''; }
          merged[k] = v;
        }
        for (const k of Object.keys(prev)) {
          if (!merged[k]) { prev[k].secret = ''; prev[k].apiKey = ''; }
        }
        return merged;
      });
      setActiveProfileId((cur) => (cur && decrypted[cur]) ? cur : (profiles.find((p) => decrypted[p.id])?.id || cur));
    })();
    return () => { cancelled = true; };
  }, [profiles, gateState]);

  const legacyLockedCount = useMemo(
    () => profiles.filter((p) => !isDeviceProfile(p)).length,
    [profiles],
  );

  const migrateLegacyProfiles = useCallback(async (oldPassword: string): Promise<number> => {
    if (!oldPassword) throw new Error('请输入旧的加密主密码');
    const legacy = profiles.filter((p) => !isDeviceProfile(p));
    let count = 0;
    let nextProfiles = [...profiles];
    let firstMigratedId: string | null = null;
    const newUnlocked: Record<string, ApiCredential> = {};
    for (const p of legacy) {
      try {
        const cred = await decryptCredentialLegacy(p, oldPassword);
        const enc = await encryptCredentialDevice(cred, { id: p.id });
        const item: StoredProfileMeta = {
          ...enc,
          label: p.label,
          keyHint: p.keyHint || maskKeyHint(cred.apiKey),
          demoTrading: p.demoTrading,
          createdAt: p.createdAt || Date.now(),
        };
        nextProfiles = nextProfiles.map((x) => (x.id === p.id ? item : x));
        newUnlocked[p.id] = cred;
        if (!firstMigratedId) firstMigratedId = p.id;
        count++;
      } catch { /* try next profile in case passwords differ */ }
    }
    if (count === 0) throw new Error('旧密码不正确，无法解密任何旧格式账户');
    saveProfiles(nextProfiles);
    setUnlocked((prev) => ({ ...prev, ...newUnlocked }));
    setProfiles(nextProfiles);
    if (firstMigratedId) setActiveProfileId(firstMigratedId);
    return count;
  }, [profiles]);

  const saveProfile = useCallback(async (cred: ApiCredential): Promise<StoredProfileMeta> => {
    if (!cred.label.trim()) throw new Error('请填写账户备注名');
    if (!cred.apiKey.trim() || !cred.secret.trim() || cred.passphrase === '') throw new Error('ApiKey、Secret、Passphrase 均不能为空');
    const clean: ApiCredential = {
      label: cred.label.trim(),
      apiKey: cred.apiKey.trim(),
      secret: cred.secret.trim(),
      passphrase: cred.passphrase,
      demoTrading: Boolean(cred.demoTrading),
    };
    const existing = profiles.find((p) => p.label === clean.label);
    const enc = await encryptCredentialDevice(clean, existing ? { id: existing.id } : undefined);
    const item: StoredProfileMeta = {
      ...enc,
      label: clean.label,
      keyHint: maskKeyHint(clean.apiKey),
      demoTrading: clean.demoTrading,
      createdAt: existing?.createdAt || Date.now(),
    };
    const nextProfiles = existing ? profiles.map((p) => (p.id === existing.id ? item : p)) : [...profiles, item];
    saveProfiles(nextProfiles);
    setProfiles(nextProfiles);
    setUnlocked((prev) => ({ ...prev, [item.id]: clean }));
    setActiveProfileId(item.id);
    return item;
  }, [profiles]);

  const removeProfile = useCallback((id: string) => {
    const next = profiles.filter((p) => p.id !== id);
    saveProfiles(next);
    setProfiles(next);
    setUnlocked((prev) => {
      const copy = { ...prev };
      if (copy[id]) { copy[id].secret = ''; delete copy[id]; }
      return copy;
    });
    if (activeProfileId === id) {
      const nextActive = next[0]?.id || null;
      setActiveProfileId(nextActive);
      if (nextActive) localStorage.setItem(LS_ACTIVE_PROFILE, nextActive);
      else localStorage.removeItem(LS_ACTIVE_PROFILE);
    }
  }, [profiles, activeProfileId]);

  const setActiveProfile = useCallback((id: string) => {
    setActiveProfileId(id);
    localStorage.setItem(LS_ACTIVE_PROFILE, id);
    setAccountReady(false);
  }, []);

  // Account data polling
  const refreshAccount = useCallback(async (force = false) => {
    const cred = activeCredRef.current;
    if (!cred) return;
    const now = Date.now();
    if (!force && now - lastAcctFetchRef.current < 1200) return;
    lastAcctFetchRef.current = now;
    setAccountLoading(true);
    try {
      const [bal, pos, cfg, orders] = await Promise.all([
        privGet<any>(cred, '/api/v5/account/balance'),
        privGet<any>(cred, '/api/v5/account/positions'),
        privGet<any>(cred, '/api/v5/account/config'),
        privGet<OrderRec>(cred, '/api/v5/trade/orders-pending', { limit: '100' }).catch(() => [] as OrderRec[]),
      ]);
      const b = bal[0] as any;
      if (b) {
        const details = Array.isArray(b.details) ? b.details.map((e: any) => ({
          ccy: String(e.ccy || ''),
          eq: dNum(e.eq),
          cashBal: dNum(e.cashBal),
          avail: Math.abs(dNum(e.availBal)) > 0 ? dNum(e.availBal) : dNum(e.availEq),
          frozen: dNum(e.frozenBal),
          eqUsd: dNum(e.eqUsd),
          upl: dNum(e.upl),
          liab: dNum(e.liab),
        })).sort((a: any, b: any) => b.eqUsd - a.eqUsd) : [];
        const usdtAvail = details.find((d: any) => d.ccy === 'USDT')?.avail ?? 0;
        const availEqVal = dNum(b.availEq) > 0 ? dNum(b.availEq) : usdtAvail;
        setAccount({ totalEq: dNum(b.totalEq), availEq: availEqVal, uTime: dNum(b.uTime), details });
      }
      setPositions(pos.map(normalizePosition).filter((p) => Math.abs(p.pos) > 0));
      setConfig(cfg[0] ? { acctLv: String((cfg[0] as any).acctLv || ''), posMode: String((cfg[0] as any).posMode || ''), uid: String((cfg[0] as any).uid || '') } : null);
      setPendingOrders(orders.filter((o) => o.state !== 'filled' && o.state !== 'canceled'));
      setAccountReady(true);
      setAccountError(null);
    } catch (e) {
      setAccountError(e instanceof Error ? e.message : '账户数据加载失败');
    } finally {
      setAccountLoading(false);
    }
  }, []);

  const refreshAlgos = useCallback(async () => {
    const cred = activeCredRef.current;
    if (!cred) { setPendingAlgos([]); return; }
    try {
      const types = ['conditional', 'oco', 'trigger', 'move_order_stop'];
      const results = await Promise.all(
        types.map((ordType) =>
          privGet<AlgoOrder>(cred, '/api/v5/trade/orders-algo-pending', { ordType, limit: '100' }).catch(() => [] as AlgoOrder[]),
        ),
      );
      const map = new Map<string, AlgoOrder>();
      for (const list of results) for (const a of list) if (a && a.algoId) map.set(a.algoId, a);
      const merged = Array.from(map.values()).sort((a, b) => Number(b.cTime) - Number(a.cTime));
      setPendingAlgos(merged);
      setAlgosError(null);
    } catch (e) {
      setAlgosError(e instanceof Error ? e.message : '策略单加载失败');
    }
  }, []);

  useEffect(() => {
    if (gateState !== 'unlocked' || !activeCred) {
      setAccount(null); setPositions([]); setPendingOrders([]); setPendingAlgos([]);
      setConfig(null); setAccountReady(false); setAccountError(null);
      return;
    }
    refreshAccount(true);
    refreshAlgos();
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refreshAccount(false);
      refreshAlgos();
    }, 5000);
    return () => clearInterval(t);
  }, [activeCred?.apiKey, activeCred?.demoTrading, gateState]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadHistory = useCallback(async () => {
    const cred = activeCredRef.current;
    if (!cred) { setHistoryOrders([]); return; }
    setHistoryLoading(true);
    try {
      const results = await Promise.allSettled([
        privGet<OrderRec>(cred, '/api/v5/trade/orders-history', { instType: 'SPOT', limit: '50' }),
        privGet<OrderRec>(cred, '/api/v5/trade/orders-history', { instType: 'SWAP', limit: '50' }),
      ]);
      const merged: OrderRec[] = [];
      let firstErr: unknown = null;
      for (const r of results) {
        if (r.status === 'fulfilled') merged.push(...r.value);
        else firstErr = r.reason;
      }
      merged.sort((a, b) => Number(b.cTime) - Number(a.cTime));
      setHistoryOrders(merged);
      setHistoryError(merged.length === 0 && firstErr ? (firstErr instanceof Error ? firstErr.message : '加载失败') : null);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (page === 'trade' && activeCred && gateState === 'unlocked') {
      loadHistory();
      const t = window.setInterval(() => loadHistory(), 20000);
      return () => clearInterval(t);
    }
  }, [page, activeCred, loadHistory, gateState]);

  const loadFills = useCallback(async (instId?: string) => {
    const cred = activeCredRef.current;
    if (!cred) return;
    setFillsLoading(true);
    try {
      const rows = await privGet<Fill>(cred, '/api/v5/trade/fills', { limit: '100', instId });
      setFills(rows.sort((a, b) => Number(b.ts) - Number(a.ts)));
    } catch { setFills([]); }
    finally { setFillsLoading(false); }
  }, []);

  const loadFunding = useCallback(async () => {
    const cred = activeCredRef.current;
    if (!cred) return;
    setFundingLoading(true);
    try {
      const rows = await privGet<FundingBalance>(cred, '/api/v5/asset/balances');
      setFunding(rows);
    } catch { /* caller may show retry */ }
    finally { setFundingLoading(false); }
  }, []);

  const spotBalanceMap = useMemo(() => {
    const m: Record<string, number> = {};
    for (const d of account?.details || []) m[d.ccy] = d.avail;
    return m;
  }, [account]);

  const marginCcyAvail = spotBalanceMap;

  const confirmAction = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ ...opts, resolve });
    });
  }, []);

  const closeConfirm = useCallback((ok: boolean) => {
    setConfirmState((cur) => {
      if (cur) setTimeout(() => cur.resolve(ok), 0);
      return null;
    });
  }, []);

  const value: AppContextValue = useMemo(() => ({
    gateState, gateUnlock, gateLock,
    theme, toggleTheme,
    page, navigate,
    selectedInstId, setSelectedInstId, selectedType, setSelectedType,
    pageParam, clearPageParam,
    instruments, instrumentsReady, tickers, markPrices, tickersLoading, tickersError, refreshTickers, wsConnected,
    watchlist, toggleWatch,
    profiles, unlocked, activeProfileId, activeCred, activeLabel,
    legacyLockedCount, migrateLegacyProfiles, saveProfile, removeProfile, setActiveProfile,
    config, account, positions, pendingOrders, pendingAlgos, algosError,
    historyOrders, historyLoading, historyError, loadHistory,
    fills, fillsLoading, loadFills,
    funding, fundingLoading, loadFunding,
    accountReady, accountError, accountLoading, refreshAccount, refreshAlgos,
    notify, toasts, confirmAction, confirmState, closeConfirm,
    spotBalanceMap, marginCcyAvail,
  }), [
    gateState, gateUnlock, gateLock,
    theme, toggleTheme, page, navigate, selectedInstId, setSelectedInstId, selectedType, setSelectedType,
    pageParam, clearPageParam, instruments, instrumentsReady, tickers, markPrices, tickersLoading, tickersError,
    refreshTickers, wsConnected, watchlist, toggleWatch, profiles, unlocked, activeProfileId, activeCred, activeLabel,
    legacyLockedCount, migrateLegacyProfiles, saveProfile, removeProfile, setActiveProfile,
    config, account, positions, pendingOrders, pendingAlgos, algosError, historyOrders, historyLoading, historyError,
    loadHistory, fills, fillsLoading, loadFills, funding, fundingLoading, loadFunding, accountReady, accountError,
    accountLoading, refreshAccount, refreshAlgos, notify, toasts, confirmAction, confirmState, closeConfirm,
    spotBalanceMap, marginCcyAvail,
  ]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

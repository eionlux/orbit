/** Pure number / string formatting helpers. Monochrome exchange conventions. */

export function decimalsOfStep(step: string | undefined): number {
  if (!step) return 2;
  const s = String(step).trim();
  if (!s || Number(s) <= 0) return 2;
  if (s.includes('e-') || s.includes('E-')) {
    const parts = s.split(/e-?/i);
    return parseInt(parts[1] || '0', 10);
  }
  const idx = s.indexOf('.');
  if (idx < 0) return 0;
  return s.length - idx - 1;
}

export function floorToStep(value: number, step: string | number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const s = String(step).trim();
  const dec = decimalsOfStep(s);
  const unit = Number(step);
  if (!Number.isFinite(unit) || unit <= 0) return value;
  const n = Math.floor((value + 1e-12) / unit) * unit;
  const factor = Math.pow(10, Math.min(dec, 12));
  return Math.round(n * factor) / factor;
}

export function ceilToStep(value: number, step: string | number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const s = String(step).trim();
  const dec = decimalsOfStep(s);
  const unit = Number(step);
  if (!Number.isFinite(unit) || unit <= 0) return value;
  const n = Math.ceil((value - 1e-12) / unit) * unit;
  const factor = Math.pow(10, Math.min(dec, 12));
  return Math.round(n * factor) / factor;
}

export function roundToStep(value: number, step: string | number): number {
  const dec = decimalsOfStep(String(step));
  return Number(value.toFixed(dec));
}

export function trimZeros(s: string): string {
  if (!s.includes('.')) return s;
  return s.replace(/0+$/, '').replace(/\.$/, '');
}

export function fmtFixed(v: number | undefined | null, decimals: number, group = false): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '--';
  const dec = Math.max(0, Math.min(12, decimals));
  return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function fmtPrice(v: number | string | undefined | null, decimals = 2): string {
  if (v === undefined || v === null || v === '') return '--';
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isFinite(n) || n === 0) return n === 0 ? (0).toFixed(Math.max(0, Math.min(decimals, 8))) : '--';
  return fmtFixed(n, decimals);
}

export function fmtQty(v: number | string | undefined | null, decimals = 4): string {
  if (v === undefined || v === null || v === '') return '--';
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isFinite(n)) return '--';
  if (n === 0) return '0';
  return trimZeros(n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: Math.min(10, decimals) }));
}

export function fmtMoney(v: number | undefined | null, decimals = 2): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '--';
  return fmtFixed(v, decimals, true);
}

export function fmtSignedMoney(v: number | undefined | null, decimals = 2): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '--';
  const norm = Math.abs(v) < Math.pow(10, -decimals) / 2 ? 0 : v;
  return (norm >= 0 ? '+' : '') + fmtFixed(norm, decimals, true);
}

/** Change percent string: flat (abs < 0.005) renders "0.00%" never "-0.00%". */
export function fmtPct(v: number | undefined | null, decimals = 2, signed = true): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '--';
  const threshold = Math.pow(10, -decimals) / 2;
  const flat = Math.abs(v) < threshold;
  const norm = flat ? 0 : v;
  return (signed && norm > 0 ? '+' : '') + norm.toFixed(decimals) + '%';
}

export function changePct(last: number, open: number): number {
  if (!Number.isFinite(last) || !Number.isFinite(open) || open <= 0) return 0;
  return ((last - open) / open) * 100;
}

export function fmtCompact(v: number | undefined | null): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  if (abs >= 1e12) return (v / 1e12).toFixed(2) + '万亿';
  if (abs >= 1e8) return (v / 1e8).toFixed(2) + '亿';
  if (abs >= 1e4) return (v / 1e4).toFixed(2) + '万';
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function shortInst(instId: string): string {
  return (instId || '').replace(/-(SWAP)$/, '').replace(/-/g, '/');
}

export function baseOf(instId: string): string {
  return (instId || '').split('-')[0] || instId;
}

/** Convert a quote-currency turnover into approximate USDT so cross-quote sorting is comparable. */
export function turnoverInUsdt(quote: string, volQuote: number, tickers: Record<string, { last: number }>): number {
  const v = volQuote || 0;
  if (!v || !quote) return v;
  if (quote === 'USDT' || quote === 'USDC' || quote === 'USDG') return v;
  const direct = tickers[`${quote}-USDT`]?.last;
  if (direct && direct > 0) return v * direct;
  const inverse = tickers[`USDT-${quote}`]?.last;
  if (inverse && inverse > 0) return v / inverse;
  const btcRate = tickers['BTC-USDT']?.last || 0;
  if (quote === 'BTC' && btcRate > 0) return v * btcRate;
  return v;
}

export function timeStr(ms: number | string | undefined, withSec = true): string {
  const n = typeof ms === 'string' ? Number(ms) : ms;
  if (!n || !Number.isFinite(n)) return '--';
  const d = new Date(n);
  const p = (x: number) => String(x).padStart(2, '0');
  const base = `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return withSec ? `${base}:${p(d.getSeconds())}` : base;
}

export function maskSecret(s: string): string {
  if (!s) return '****';
  if (s.length <= 8) return s.slice(0, 2) + '****' + s.slice(-2);
  return s.slice(0, 4) + '…' + s.slice(-4);
}

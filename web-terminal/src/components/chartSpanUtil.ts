import type { Chart } from 'klinecharts';
import type { Fill } from '../types';
import { roundToStep } from '../lib/format';

export const MAIN_PANE_ID = 'candle_pane';

const BAR_MS: Record<string, number> = {
  '1m': 60000,
  '3m': 180000,
  '5m': 300000,
  '15m': 900000,
  '30m': 1800000,
  '1H': 3600000,
  '2H': 7200000,
  '4H': 14400000,
  '6H': 21600000,
  '12H': 43200000,
  '1D': 86400000,
  '1W': 604800000,
  '1M': 2592000000,
};

export function barDurationMs(bar: string): number {
  return BAR_MS[bar] || 900000;
}

export interface PaneBox {
  top: number;
  bottom: number;
}

export function mainPaneBox(chart: Chart | null, fallbackHeight: number): PaneBox {
  if (chart) {
    const c = chart as unknown as {
      getDrawPaneById?: (id: string) => { getBounding?: () => { top: number; height: number } };
    };
    const r = c.getDrawPaneById?.(MAIN_PANE_ID)?.getBounding?.();
    if (r && Number.isFinite(r.top) && Number.isFinite(r.height)) {
      return { top: r.top, bottom: r.top + r.height };
    }
  }
  return { top: 40, bottom: Math.max(80, fallbackHeight - 30) };
}

export function priceToY(chart: Chart | null, price: number): number | null {
  if (!chart || !(price > 0)) return null;
  const r = chart.convertToPixel({ value: price }, { paneId: MAIN_PANE_ID, absolute: true }) as { y?: number };
  return r && typeof r.y === 'number' && Number.isFinite(r.y) ? r.y : null;
}

export function tsToX(chart: Chart | null, ts: number): number | null {
  if (!chart || !(ts > 0)) return null;
  const res = chart.convertToPixel({ timestamp: ts }, { paneId: MAIN_PANE_ID, absolute: true }) as unknown as { x?: number };
  return res && typeof res.x === 'number' && Number.isFinite(res.x) ? res.x : null;
}

export function yToStepPrice(chart: Chart, localY: number, tickNum: string): number {
  const res = chart.convertFromPixel([{ y: localY }], { paneId: MAIN_PANE_ID, absolute: true });
  const pt = (Array.isArray(res) ? res[0] : res) as { value?: number } | undefined;
  const raw = pt && typeof pt.value === 'number' && Number.isFinite(pt.value) ? pt.value : 0;
  if (!(raw > 0)) return 0;
  const unit = Number(tickNum) > 0 ? Number(tickNum) : 0.01;
  const snapped = Math.round(raw / unit) * unit;
  return roundToStep(snapped, tickNum);
}

export interface GroupedMark {
  key: string;
  ts: number;
  side: 'buy' | 'sell';
  price: number;
  qty: number;
  count: number;
}

export function groupFillsByBar(chart: Chart, fills: Fill[], bar: string): GroupedMark[] {
  const bars = chart.getDataList() || [];
  if (!bars.length) return [];
  const span = barDurationMs(bar);
  const buckets = new Map<string, { ts: number; side: 'buy' | 'sell'; pv: number; q: number; n: number }>();

  for (const f of fills) {
    const ts = Number(f.ts);
    const px = Number(f.fillPx);
    const q = Number(f.fillSz);
    if (!Number.isFinite(ts) || ts <= 0 || !(px > 0) || !(q > 0)) continue;
    const side: 'buy' | 'sell' = f.side === 'buy' ? 'buy' : 'sell';
    // Find bar open time by binary search over loaded candles
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bars[mid].timestamp <= ts) lo = mid;
      else hi = mid - 1;
    }
    const firstTs = bars[0].timestamp;
    const lastTs = bars[bars.length - 1].timestamp + span;
    if (ts < firstTs - span || ts > lastTs) continue;
    const bts = bars[lo].timestamp <= ts ? bars[lo].timestamp : Math.floor(ts / span) * span;
    const key = `${bts}_${side}`;
    const prev = buckets.get(key) || { ts: bts, side, pv: 0, q: 0, n: 0 };
    prev.pv += px * q;
    prev.q += q;
    prev.n += 1;
    buckets.set(key, prev);
  }

  return Array.from(buckets.entries()).map(([key, v]) => ({
    key,
    ts: v.ts,
    side: v.side,
    price: v.q > 0 ? v.pv / v.q : 0,
    qty: v.q,
    count: v.n,
  }));
}

export function spotBuyVwap(fills: Fill[]): { avg: number; qty: number } {
  let qty = 0;
  let pv = 0;
  for (const f of fills) {
    if (f.side !== 'buy') continue;
    const p = Number(f.fillPx);
    const q = Number(f.fillSz);
    if (p > 0 && q > 0) {
      pv += p * q;
      qty += q;
    }
  }
  return { avg: qty > 0 ? pv / qty : 0, qty };
}


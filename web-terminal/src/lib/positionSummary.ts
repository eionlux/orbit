import { AlgoOrder, Instrument, Position } from '../types';
import { estimateClosePnl, estimateReturnPct, triggerTypeLabel } from './tradeMath';

export interface TpSlInfo {
  count: number;
  algoIds: string[];
  tpPrices: string[];
  slPrices: string[];
  triggerTypeLabel: string;
  stateLabel: string;
  tpPnl: number | null;
  slPnl: number | null;
  tpReturnPct: number | null;
  slReturnPct: number | null;
}

export function posDir(pos: Position): number {
  return pos.posSide === 'long' || (pos.posSide === 'net' && pos.pos > 0) ? 1 : -1;
}

export function posIsLong(pos: Position): boolean {
  return posDir(pos) === 1;
}

export function fmtTriggerType(v?: string): string {
  return triggerTypeLabel(v || 'last');
}

export function buildTpSlSummary(pos: Position, algos: AlgoOrder[], ins: Instrument | undefined): TpSlInfo | null {
  const mine = algos.filter((a) => a.instId === pos.instId && (a.tpTriggerPx || a.slTriggerPx));
  if (!mine.length) return null;
  const first = mine[0];
  const sizeAbs = Math.abs(pos.pos);
  const qty = Number(first.sz) > 0 ? Math.min(Number(first.sz), sizeAbs) : sizeAbs;
  const dir = posDir(pos);
  const tpPx = Number(first.tpTriggerPx) || 0;
  const slPx = Number(first.slTriggerPx) || 0;
  const tpPnl = tpPx > 0 ? estimateClosePnl({ price: tpPx, entryPx: pos.avgPx, size: qty, dir, ins }) : null;
  const slPnl = slPx > 0 ? estimateClosePnl({ price: slPx, entryPx: pos.avgPx, size: qty, dir, ins }) : null;
  const marginSlice = pos.margin > 0 && sizeAbs > 0 ? pos.margin * (qty / sizeAbs) : undefined;

  const tpSet = new Set<string>(mine.map((m) => m.tpTriggerPx).filter((s): s is string => Boolean(s)));
  const slSet = new Set<string>(mine.map((m) => m.slTriggerPx).filter((s): s is string => Boolean(s)));
  const stateMap: Record<string, string> = { live: '生效中', order_created: '已触发下单', partially_effective: '部分生效', pause: '暂停' };

  return {
    count: mine.length,
    algoIds: mine.map((m) => m.algoId),
    tpPrices: Array.from(tpSet),
    slPrices: Array.from(slSet),
    triggerTypeLabel: fmtTriggerType(first.tpTriggerPxType || first.slTriggerPxType || first.triggerPxType),
    stateLabel: stateMap[first.state] || (first.state === 'effective' ? '已生效' : first.state || '生效中'),
    tpPnl,
    slPnl,
    tpReturnPct: tpPnl !== null ? estimateReturnPct({ pnl: tpPnl, entryPx: pos.avgPx, size: qty, ins, marginSlice }) : null,
    slReturnPct: slPnl !== null ? estimateReturnPct({ pnl: slPnl, entryPx: pos.avgPx, size: qty, ins, marginSlice }) : null,
  };
}

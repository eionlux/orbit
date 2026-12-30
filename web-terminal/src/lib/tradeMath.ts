import { InstType, Instrument } from '../types';
import { floorToStep } from './format';

export const isDerivativeType = (type: InstType) => type === 'SWAP';

/** Spot: 买入/卖出; Perpetual: 做多/做空 */
export function tradeSideLabel(type: InstType, side: string): string {
  const buy = side === 'buy';
  if (type === 'SPOT') return buy ? '买入' : '卖出';
  return buy ? '做多' : '做空';
}

/** Short verb for buttons/confirmations: 买入 BTC / 开多 BTC */
export function tradeSideVerb(type: InstType, side: string): string {
  const buy = side === 'buy';
  if (type === 'SPOT') return buy ? '买入' : '卖出';
  return buy ? '开多' : '开空';
}

export function tradeOppositeSide(side: string): string {
  return side === 'buy' ? 'sell' : 'buy';
}

export function tradeSideBlockReason(opts: {
  type: InstType;
  side: string;
  acctLv: string;
  accountReady: boolean;
  spotBaseAvailable: number;
  base: string;
}): string | null {
  const { type, side, acctLv, accountReady, spotBaseAvailable, base } = opts;
  if (isDerivativeType(type)) {
    if (accountReady && acctLv === '1') {
      return '当前账户为「现货模式」，OKX 不支持永续合约下单。请到 OKX 切换为合约/多币种保证金模式';
    }
    return null;
  }
  if (side === 'sell' && accountReady && spotBaseAvailable <= 0) {
    return `可用 ${base} 为 0，无法卖出；请先买入或从资金账户转入 ${base}`;
  }
  return null;
}

export interface TradeEstimate {
  ready: boolean;
  price: number;
  notional: number;
  fee: number;
  margin: number;
  baseQty: number;
  contracts: number;
  inQuote: boolean;
}

export function tradeEstimate(opts: {
  type: InstType;
  side: string;
  orderType: string;
  inQuote: boolean;
  amount: number;
  price: number;
  contractValue: number;
  lotSz: string;
  leverage: number;
  spotMargin: boolean;
  feeRate?: number;
}): TradeEstimate {
  const {
    type, side, orderType, inQuote, amount, price,
    contractValue, lotSz, leverage, spotMargin, feeRate = 0.001,
  } = opts;
  const empty = (): TradeEstimate => ({
    ready: false, price, notional: 0, fee: 0, margin: 0, baseQty: 0, contracts: 0, inQuote,
  });
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amount) || amount <= 0) return empty();

  if (isDerivativeType(type)) {
    if (contractValue <= 0) return empty();
    const raw = inQuote ? amount / (price * contractValue) : amount;
    const contracts = floorToStep(raw, lotSz);
    const baseQty = contracts * contractValue;
    const notional = baseQty * price;
    const lever = leverage <= 0 ? 1 : leverage;
    return { ready: contracts > 0, price, notional, fee: notional * feeRate, margin: notional / lever, baseQty, contracts, inQuote };
  }

  const cashQuoteMarketBuy = !spotMargin && side === 'buy' && inQuote && orderType === 'market';
  const baseQty = floorToStep(inQuote ? amount / price : amount, lotSz);
  const notional = cashQuoteMarketBuy ? amount : baseQty * price;
  const lever = spotMargin ? Math.max(1, leverage) : 1;
  return { ready: baseQty > 0, price, notional, fee: notional * feeRate, margin: notional / lever, baseQty, contracts: 0, inQuote };
}

export function tradeConvertAmount(opts: {
  type: InstType;
  fromQuote: boolean;
  value: number;
  price: number;
  contractValue: number;
  lotSz: string;
}): number {
  const { type, fromQuote, value, price, contractValue, lotSz } = opts;
  if (!Number.isFinite(value) || value <= 0 || price <= 0) return value;
  if (isDerivativeType(type)) {
    if (contractValue <= 0) return value;
    if (fromQuote) return floorToStep(value / (price * contractValue), lotSz);
    return value * contractValue * price;
  }
  if (fromQuote) return floorToStep(value / price, lotSz);
  return value * price;
}

export interface PercentBudget {
  quoteBudget: number;
  contracts: number;
}

export function tradePercentBudget(opts: {
  type: InstType;
  side: string;
  pct: number;
  availableMargin: number;
  quoteBalance: number;
  baseBalance: number;
  leverage: number;
  spotMargin: boolean;
  price: number;
  contractValue: number;
  lotSz: string;
}): PercentBudget {
  const { type, side, pct, availableMargin, quoteBalance, baseBalance, leverage, spotMargin, price, contractValue, lotSz } = opts;
  const p = Math.max(0, Math.min(100, pct)) / 100;
  if (p <= 0 || price <= 0) return { quoteBudget: 0, contracts: 0 };
  const lever = leverage <= 0 ? 1 : leverage;
  if (isDerivativeType(type)) {
    if (contractValue <= 0) return { quoteBudget: 0, contracts: 0 };
    const budget = availableMargin * lever * p;
    const contracts = floorToStep(budget / (price * contractValue), lotSz);
    return { quoteBudget: contracts * contractValue * price, contracts };
  }
  if (spotMargin) return { quoteBudget: availableMargin * lever * p, contracts: 0 };
  if (side === 'buy') return { quoteBudget: quoteBalance * p, contracts: 0 };
  const base = floorToStep(baseBalance * p, lotSz);
  return { quoteBudget: base * price, contracts: 0 };
}

export const K_TRIGGER_TYPES: Array<[string, string]> = [
  ['last', '最新价'],
  ['mark', '标记价'],
  ['index', '指数价'],
];

export function triggerTypeLabel(t: string | undefined): string {
  const hit = K_TRIGGER_TYPES.find((x) => x[0] === t);
  return hit ? hit[1] : '最新价';
}

export function approximateLiquidationMovePct(leverage: number): number {
  return leverage <= 0 ? 100 : 100 / leverage;
}

export function estimateClosePnl(opts: {
  price: number;
  entryPx: number;
  size: number;
  dir: number;
  ins?: Instrument;
}): number {
  const { price, entryPx, size, dir, ins } = opts;
  if (!Number.isFinite(price) || !Number.isFinite(entryPx) || !Number.isFinite(size)) return 0;
  if (price <= 0 || entryPx <= 0 || size <= 0) return 0;
  if (ins && ins.instType === 'SWAP') {
    const cv = ins.contractValue === 0 ? 1 : ins.contractValue;
    const inverse = ins.settle !== '' && ins.settle === ins.base;
    if (inverse) return dir * (1 / entryPx - 1 / price) * size * cv * price;
    return dir * (price - entryPx) * size * cv;
  }
  return dir * (price - entryPx) * size;
}

export function estimateReturnPct(opts: {
  pnl: number;
  entryPx: number;
  size: number;
  ins?: Instrument;
  marginSlice?: number;
}): number {
  const { pnl, entryPx, size, ins, marginSlice } = opts;
  if (!Number.isFinite(pnl) || !Number.isFinite(entryPx) || !Number.isFinite(size)) return 0;
  if (marginSlice !== undefined && marginSlice !== null && marginSlice > 0 && Number.isFinite(marginSlice)) {
    return (pnl / marginSlice) * 100;
  }
  const isContract = ins?.instType === 'SWAP';
  const cv = isContract && ins && ins.contractValue !== 0 ? ins.contractValue : 1;
  const notional = entryPx * size * cv;
  if (notional <= 0) return 0;
  return (pnl / notional) * 100;
}

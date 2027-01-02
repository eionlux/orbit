export type InstType = 'SPOT' | 'SWAP';

export interface Instrument {
  instId: string;
  instType: InstType;
  baseCcy: string;
  quoteCcy: string;
  base: string;
  quote: string;
  settle: string;
  tickSz: string;
  lotSz: string;
  minSz: string;
  ctVal: string;
  ctMult: string;
  ctValCcy: string;
  state: string;
  contractValue: number;
  maxLever?: number;
  priceDecimals: number;
  sizeDecimals: number;
}

export interface Ticker {
  instId: string;
  last: number;
  lastSz: number;
  askPx: number;
  bidPx: number;
  open24h: number;
  high24h: number;
  low24h: number;
  vol24h: number;
  volCcy24h: number;
  sodUtc8: number;
  ts: number;
}

export interface BalanceEntry {
  ccy: string;
  eq: number;
  cashBal: number;
  avail: number;
  frozen: number;
  eqUsd: number;
  upl: number;
  liab: number;
}

export interface AccountSnapshot {
  totalEq: number;
  availEq: number;
  uTime: number;
  details: BalanceEntry[];
}

export interface Position {
  instId: string;
  instType: string;
  posSide: string; // long | short | net
  pos: number;
  avgPx: number;
  markPx: number;
  liqPx: number;
  upl: number;
  uplRatio: number;
  lever: number;
  margin: number;
  mgnMode: string;
  notionalUsd: number;
  cTime?: number;
}

export interface OrderRec {
  ordId: string;
  instId: string;
  instType: string;
  tdMode: string;
  side: string;
  ordType: string;
  posSide?: string;
  sz: string;
  px: string;
  accFillSz?: string;
  fillSz?: string;
  avgPx?: string;
  fee?: string;
  feeCcy?: string;
  state: string;
  reduceOnly?: boolean;
  cTime: string;
  uTime?: string;
}

export interface AlgoOrder {
  algoId: string;
  instId: string;
  instType: string;
  tdMode: string;
  side: string;
  posSide?: string;
  sz?: string;
  closeFraction?: string;
  ordType: string;
  tpTriggerPx?: string;
  tpOrdPx?: string;
  slTriggerPx?: string;
  slOrdPx?: string;
  tpTriggerPxType?: string;
  slTriggerPxType?: string;
  triggerPxType?: string;
  state: string;
  reduceOnly?: boolean;
  cTime: string;
}

export interface Fill {
  tradeId: string;
  ordId: string;
  instId: string;
  instType: string;
  side: string;
  posSide?: string;
  fillPx: string;
  fillSz: string;
  fee?: string;
  feeCcy?: string;
  ts: string;
}

export interface AccountConfig {
  acctLv: string; // 1 简单(现货) 2 单币种 3 多币种 4 组合
  posMode: string; // long_short_mode | net_mode
  uid?: string;
}

export interface CurrencyChain {
  ccy: string;
  chain: string;
  canWd: boolean;
  canDep: boolean;
  minFee?: string;
  maxFee?: string;
  wdFee?: string;
  minWd?: string;
  minDep?: string;
  wdTickSz?: string;
  mainNet?: boolean;
  needTag?: boolean;
}

export interface FundingBalance {
  ccy: string;
  bal: string;
  availBal: string;
  frozenBal: string;
}

export interface BillItem {
  billId: string;
  instId?: string;
  type: string;
  subType?: string;
  ccy: string;
  balChg: string;
  bal: string;
  fee?: string;
  ts: string;
}

export interface BorrowHistoryItem {
  ts: string;
  ccy: string;
  side: string;
  amt: string;
  mgnMode: string;
  instId?: string;
}

export interface ApiCredential {
  label: string;
  apiKey: string;
  secret: string;
  passphrase: string;
  demoTrading: boolean;
}

export interface StoredProfileMeta {
  id: string;
  label: string;
  keyHint: string; // e.g. abcd…wxyz (only masked hint, never full secret)
  demoTrading: boolean;
  ciphertext: string; // base64 AES-256-CBC( JSON credential + secretCipher )
  iv: string;
  kdfSalt: string;
  kdfIter: number;
  createdAt: number;
}

export type PageKey = 'home' | 'trade' | 'markets' | 'positions' | 'assets' | 'settings';
export type ThemeMode = 'dark' | 'light';

export interface PositionTpSlSummary {
  tpPrice?: string;
  tpOrdPx?: string;
  slPrice?: string;
  slOrdPx?: string;
  triggerType?: string;
  orderCount: number;
  algoIds: string[];
  partial?: boolean;
}

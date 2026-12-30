import React, { useEffect, useMemo, useRef, useState } from 'react';
import { pubGet } from '../lib/okxClient';
import { okxWs } from '../lib/wsClient';
import { decimalsOfStep, fmtPrice, fmtQty, timeStr } from '../lib/format';

interface Level { px: number; sz: number }
interface TradeItem { tradeId: string; px: number; sz: number; side: string; ts: number }

export const OrderBook = React.memo(function OrderBook({
  instId,
  tickSz,
  lastPrice = 0,
  open24h = 0,
  onPickPrice,
  embedded = false,
}: {
  instId: string;
  tickSz: string;
  lastPrice?: number;
  open24h?: number;
  onPickPrice?: (px: string) => void;
  embedded?: boolean;
}) {
  const [tab, setTab] = useState<'book' | 'trades'>('book');
  const [asks, setAsks] = useState<Level[]>([]);
  const [bids, setBids] = useState<Level[]>([]);
  const [trades, setTrades] = useState<TradeItem[]>([]);
  const [groupIdx, setGroupIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const instRef = useRef(instId);
  instRef.current = instId;

  const multipliers = useMemo(() => {
    const d = decimalsOfStep(tickSz);
    if (d >= 3) return [1, 10, 100];
    return [1, 5, 10];
  }, [tickSz]);
  const step = Number(tickSz || '0.01') * (multipliers[groupIdx] || 1);
  const dec = Math.max(0, decimalsOfStep(String(step)));

  useEffect(() => {
    setGroupIdx(0);
    setLoading(true);
    setErr(null);
    setTrades([]);
    let cancelled = false;
    let timer: number | undefined;

    const grabBook = async () => {
      try {
        const rows = await pubGet<any>('/api/v5/market/books', { instId, sz: '50' });
        if (cancelled || !rows[0]) return;
        const parse = (arr: any[]): Level[] => arr.map((r) => ({ px: Number(r[0]), sz: Number(r[1]) })).filter((l) => l.px > 0);
        const newAsks = parse(rows[0].asks || []);
        const newBids = parse(rows[0].bids || []);
        setAsks((prev) => (sameLevels(prev, newAsks) ? prev : newAsks));
        setBids((prev) => (sameLevels(prev, newBids) ? prev : newBids));
        setErr(null);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : '盘口加载失败');
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (!cancelled) timer = window.setTimeout(grabBook, 1200);
    };
    grabBook();

    pubGet<any>('/api/v5/market/trades', { instId, limit: '50' }).then((rows) => {
      if (cancelled) return;
      setTrades(rows.map((r) => ({ tradeId: String(r.tradeId), px: Number(r.px), sz: Number(r.sz), side: String(r.side), ts: Number(r.ts) })));
    }).catch(() => {});

    // Buffer incoming WS trades and flush at most once per 250ms (prevents render storms)
    const tradeBuf: TradeItem[] = [];
    let tradeTimer: number | null = null;
    const flushTrades = () => {
      tradeTimer = null;
      if (cancelled || tradeBuf.length === 0) return;
      const batch = tradeBuf.splice(0, tradeBuf.length);
      setTrades((prev) => {
        const seen = new Set(prev.map((p) => p.tradeId));
        const fresh: TradeItem[] = [];
        for (const t of batch) {
          if (!seen.has(t.tradeId)) { seen.add(t.tradeId); fresh.push(t); }
        }
        if (fresh.length === 0) return prev;
        return [...fresh, ...prev].slice(0, 50);
      });
    };

    const unsub = okxWs.subscribe('trades', instId, (_arg, data) => {
      if (!data || !data.length) return;
      const mapped: TradeItem[] = data.map((r: any) => ({ tradeId: String(r.tradeId), px: Number(r.px), sz: Number(r.sz), side: String(r.side), ts: Number(r.ts) })).reverse();
      tradeBuf.push(...mapped);
      if (tradeBuf.length > 200) tradeBuf.splice(0, tradeBuf.length - 200);
      if (tradeTimer === null) tradeTimer = window.setTimeout(flushTrades, 250);
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (tradeTimer !== null) clearTimeout(tradeTimer);
      unsub();
    };
  }, [instId]);

  const aggregated = useMemo(() => {
    const agg = (levels: Level[], isBid: boolean): Level[] => {
      const m = new Map<number, number>();
      for (const l of levels) {
        const bucket = isBid ? Math.floor(l.px / step) * step : Math.ceil(l.px / step) * step;
        const key = Number(bucket.toFixed(8));
        m.set(key, (m.get(key) || 0) + l.sz);
      }
      const arr = Array.from(m.entries()).map(([px, sz]) => ({ px, sz }));
      arr.sort((a, b) => (isBid ? b.px - a.px : a.px - b.px));
      return arr;
    };
    const a = agg(asks, false);
    const b = agg(bids, true);
    const aTop = a.slice(0, 11);
    const bTop = b.slice(0, 11);
    // cumulative depth for bars
    let ca = 0;
    const asksCum = aTop.map((l) => { ca += l.sz; return { ...l, cum: ca }; }).reverse(); // display top=farthest
    let cb = 0;
    const bidsCum = bTop.map((l) => { cb += l.sz; return { ...l, cum: cb }; });
    const maxCum = Math.max(1e-12, ca, cb);
    const aTotal = aTop.reduce((s, l) => s + l.sz, 0);
    const bTotal = bTop.reduce((s, l) => s + l.sz, 0);
    const bidPct = aTotal + bTotal > 0 ? (bTotal / (aTotal + bTotal)) * 100 : 50;
    return { asksCum: asksCum.reverse(), bidsCum, maxCum, bidPct, askPct: 100 - bidPct };
  }, [asks, bids, step]);

  // Display asks highest-first at top: asksCum built reversed above gives ascending; flip so highest at top
  const displayAsks = useMemo(() => {
    return [...aggregated.asksCum].sort((a, b) => b.px - a.px);
  }, [aggregated]);

  const last = lastPrice || 0;
  const bestAsk = asks[0]?.px || 0;
  const bestBid = bids[0]?.px || 0;
  const spread = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : 0;
  const lastPx = last || bestBid || bestAsk;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="book-tabs">
        <button className={`tab-line-btn ${tab === 'book' ? 'active' : ''}`} onClick={() => setTab('book')}>盘口</button>
        <button className={`tab-line-btn ${tab === 'trades' ? 'active' : ''}`} onClick={() => setTab('trades')}>最新成交</button>
        {tab === 'book' && (
          <div className="flex gap4" style={{ marginLeft: 'auto' }}>
            {multipliers.map((m, idx) => (
              <button key={m} className={`bar-btn ${groupIdx === idx ? 'active' : ''}`} onClick={() => setGroupIdx(idx)} title="档位精度">
                {Number((Number(tickSz || '0.01') * m).toPrecision(4))}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'book' ? (
        <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="book-head-row">
            <span>价格({instId.split('-')[1]})</span>
            <span>数量({instId.split('-')[0]})</span>
            <span>累计</span>
          </div>
          {err && <div className="muted" style={{ padding: '4px 10px' }}>盘口异常：{err}</div>}
          {loading && asks.length === 0 ? (
            <div className="state-box">加载深度中…</div>
          ) : (
            <>
              <div>
                {displayAsks.map((l, i) => (
                  <div className="book-row" key={`a-${l.px}`} onClick={() => onPickPrice?.(fmtFixedPlain(l.px, dec))} title="点击回填委托价格">
                    <div className="depth-bar depth-ask" style={{ width: `${Math.min(100, (l.cum / aggregated.maxCum) * 100)}%` }} />
                    <span className="down-txt">{fmtPrice(l.px, dec)}</span>
                    <span className="txt-2">{fmtQty(l.sz, 4)}</span>
                    <span className="txt-3">{fmtQty(l.cum, 3)}</span>
                  </div>
                ))}
              </div>
              <div className="book-mid">
                <div className="between">
                  <span className="price" style={{ fontSize: 18, fontWeight: 800, color: last > 0 ? (open24h > 0 ? (last >= open24h ? 'var(--up)' : 'var(--down)') : 'var(--up)') : undefined }}>
                    {lastPx > 0 ? fmtPrice(lastPx, decimalsOfStep(tickSz)) : '--'}
                  </span>
                  <span className="tag tag-muted">最新价</span>
                </div>
                <div className="between mt4 muted" style={{ fontSize: 11 }}>
                  <span>价差 <span className="price">{fmtPrice(spread, dec)}</span></span>
                  <span>最优卖 {bestAsk ? fmtPrice(bestAsk, dec) : '--'}</span>
                </div>
              </div>
              <div>
                {aggregated.bidsCum.map((l) => (
                  <div className="book-row" key={`b-${l.px}`} onClick={() => onPickPrice?.(fmtFixedPlain(l.px, dec))} title="点击回填委托价格">
                    <div className="depth-bar depth-bid" style={{ width: `${Math.min(100, (l.cum / aggregated.maxCum) * 100)}%` }} />
                    <span className="up-txt" style={{ fontWeight: 700 }}>{fmtPrice(l.px, dec)}</span>
                    <span className="txt-2">{fmtQty(l.sz, 4)}</span>
                    <span className="txt-3">{fmtQty(l.cum, 3)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="mt-auto" style={{ borderTop: '1px solid var(--line)', paddingTop: 6, paddingBottom: 4 }}>
            <div className="between" style={{ padding: '0 10px', fontSize: 11 }}>
              <span>买 <strong className="price up-txt">{aggregated.bidPct.toFixed(1)}%</strong></span>
              <span>卖 <strong className="price down-txt">{aggregated.askPct.toFixed(1)}%</strong></span>
            </div>
            <div className="ratio-track">
              <div className="ratio-bid" style={{ width: `${aggregated.bidPct}%` }} />
              <div className="ratio-ask" style={{ width: `${aggregated.askPct}%` }} />
            </div>
            <div className="muted" style={{ padding: '0 10px 4px', fontSize: 10.5 }}>绿色=买盘深度 · 红色=卖盘深度</div>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
          <div className="book-head-row"><span>价格</span><span>数量</span><span>时间</span></div>
          {trades.length === 0 ? <div className="state-box">暂无逐笔成交</div> : trades.map((t) => (
            <div className="book-row" key={t.tradeId} onClick={() => onPickPrice?.(String(t.px))}>
              <span className={t.side === 'buy' ? 'up-txt' : 'down-txt'} style={{ fontWeight: t.side === 'buy' ? 700 : 400 }}>
                {t.side === 'buy' ? '▲ ' : '▼ '}{fmtPrice(t.px, decimalsOfStep(tickSz))}
              </span>
              <span className="txt-2">{fmtQty(t.sz, 5)}</span>
              <span className="txt-3">{timeStr(t.ts).split(' ')[1] || timeStr(t.ts)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

function sameLevels(a: Level[], b: Level[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].px !== b[i].px || a[i].sz !== b[i].sz) return false;
  }
  return true;
}

function fmtFixedPlain(v: number, dec: number): string {
  return v.toFixed(Math.max(0, Math.min(12, dec)));
}

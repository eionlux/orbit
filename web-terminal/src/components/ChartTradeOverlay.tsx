import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Chart } from 'klinecharts';
import { RotateCcw } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { privGet } from '../lib/okxClient';
import { estimateClosePnl } from '../lib/tradeMath';
import { decimalsOfStep, fmtPrice, fmtSignedMoney, roundToStep } from '../lib/format';
import { posIsLong } from '../lib/positionSummary';
import { TpSlModal, type TpSlTarget } from './TpSlModal';
import { mainPaneBox, priceToY, tsToX, yToStepPrice, groupFillsByBar, spotBuyVwap } from './chartSpanUtil';

import { OverlayLineView } from './OverlayLineView';
import type { Fill } from '../types';

interface Props {
  chart: Chart | null;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  instId: string;
  tickSz: string;
  bar: string;
  showMarks: boolean;
  showLines: boolean;
}

export const ChartTradeOverlay = React.memo(function ChartTradeOverlay(props: Props) {
  const { chart, canvasRef, instId, tickSz, bar, showMarks, showLines } = props;
  const { positions, pendingAlgos, activeCred, instruments, markPrices, tickers, gateState } = useApp();
  const isSpot = !instId.endsWith('-SWAP');
  const ins = instruments[instId];
  const stepStr = tickSz && Number(tickSz) > 0 ? tickSz : '0.01';
  const tickUnit = Number(stepStr);
  const priceDec = decimalsOfStep(stepStr) || ins?.priceDecimals || 2;

  const pos = useMemo(
    () => positions.find((p) => p.instId === instId && Math.abs(Number(p.pos) || 0) > 0),
    [positions, instId],
  );

  const liveTpSl = useMemo(() => {
    let tp = 0;
    let sl = 0;
    for (const a of pendingAlgos) {
      if (a.instId !== instId) continue;
      const t = Number(a.tpTriggerPx) || 0;
      const s = Number(a.slTriggerPx) || 0;
      if (t > 0 && tp === 0) tp = t;
      if (s > 0 && sl === 0) sl = s;
    }
    return { tp, sl };
  }, [pendingAlgos, instId]);

  const [fills, setFills] = useState<Fill[]>([]);
  useEffect(() => {
    setFills([]);
    if (!activeCred || gateState !== 'unlocked') return;
    let cancelled = false;
    const pull = async () => {
      try {
        let rows: Fill[];
        try {
          rows = await privGet<Fill>(activeCred, '/api/v5/trade/fills-history', { instId, limit: '100' });
        } catch {
          rows = await privGet<Fill>(activeCred, '/api/v5/trade/fills', { instId, limit: '100' });
        }
        if (cancelled) return;
        setFills((Array.isArray(rows) ? rows : []).filter((f) => f.instId === instId && Number(f.fillPx) > 0));
      } catch { /* keep last good */ }
    };
    pull();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') pull();
    }, 25000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeCred, instId, gateState]);

  const [geomTick, setGeomTick] = useState(0);
  useEffect(() => {
    if (!chart) return;
    let raf = 0;
    const bump = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setGeomTick((n) => (n + 1) % 1000000));
    };
    chart.subscribeAction('onZoom', bump);
    chart.subscribeAction('onScroll', bump);
    chart.subscribeAction('onVisibleRangeChange', bump);
    chart.subscribeAction('onCrosshairChange', bump);
    const el = canvasRef.current;
    let ro: ResizeObserver | null = null;
    if (el) {
      ro = new ResizeObserver(bump);
      ro.observe(el);
    }
    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible') bump();
    }, 300);
    return () => {
      cancelAnimationFrame(raf);
      chart.unsubscribeAction('onZoom', bump);
      chart.unsubscribeAction('onScroll', bump);
      chart.unsubscribeAction('onVisibleRangeChange', bump);
      chart.unsubscribeAction('onCrosshairChange', bump);
      if (ro) ro.disconnect();
      window.clearInterval(iv);
    };
  }, [chart, canvasRef]);

  const spotCost = useMemo(() => spotBuyVwap(fills), [fills]);
  const posEntry = pos && Number(pos.avgPx) > 0 ? Number(pos.avgPx) : 0;
  const costPrice = posEntry > 0 ? posEntry : (isSpot ? spotCost.avg : 0);
  const dir = pos ? (posIsLong(pos) ? 1 : -1) : 1;
  const qtyForPnl = pos ? Math.abs(Number(pos.pos) || 0) : spotCost.qty;
  const liveRefPx = markPrices[instId] || tickers[instId]?.last || 0;
  const refPrice = costPrice > 0 ? costPrice : liveRefPx;

  // Draft TP/SL are NULL by default — only created when user pulls them out from the cost line handle
  const [tpDraft, setTpDraft] = useState<number | null>(null);
  const [slDraft, setSlDraft] = useState<number | null>(null);
  const [dragKind, setDragKind] = useState<'tp' | 'sl' | 'pull' | null>(null);
  const dragInfoRef = useRef<{ mode: 'tp' | 'sl' | 'pull'; pid: number; startClientY: number; active: 'tp' | 'sl' | null } | null>(null);
  const [modalTarget, setModalTarget] = useState<TpSlTarget | null>(null);

  useEffect(() => {
    setTpDraft(null);
    setSlDraft(null);
    setDragKind(null);
    setModalTarget(null);
  }, [instId, activeCred]);

  const startDrag = (kind: 'tp' | 'sl', ev: React.PointerEvent) => {
    if (!chart) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    dragInfoRef.current = { mode: kind, pid: ev.pointerId, startClientY: ev.clientY, active: kind };
    setDragKind(kind);
  };

  const startPull = (ev: React.PointerEvent) => {
    if (!chart || costPrice <= 0) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    dragInfoRef.current = { mode: 'pull', pid: ev.pointerId, startClientY: ev.clientY, active: null };
    setDragKind('pull');
  };

  useEffect(() => {
    if (!dragKind || !chart) return;
    const info = dragInfoRef.current;
    if (!info) return;
    const pid = info.pid;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const el = canvasRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const box = mainPaneBox(chart, el.clientHeight);
      const minY = box.top + 8;
      const maxY = Math.max(minY + 1, box.bottom - 8);
      const yLocal = Math.max(minY, Math.min(maxY, ev.clientY - rect.top));
      const p = yToStepPrice(chart, yLocal, stepStr);
      if (!(p > 0)) return;

      if (info.mode === 'tp' || info.mode === 'sl') {
        if (info.mode === 'tp') setTpDraft(p);
        else setSlDraft(p);
        return;
      }

      // Pulling out from cost handle: up = TP line, down = SL line (threshold 5px)
      const dy = ev.clientY - info.startClientY;
      if (info.active === null && Math.abs(dy) < 5) return;
      const nextKind: 'tp' | 'sl' = dy < 0 ? 'tp' : 'sl';
      if (info.active && info.active !== nextKind) {
        if (info.active === 'tp') setTpDraft(null);
        else setSlDraft(null);
      }
      info.active = nextKind;
      let priceVal = p;
      if (costPrice > 0) {
        if (nextKind === 'tp' && priceVal <= costPrice) priceVal = roundToStep(costPrice + tickUnit, stepStr);
        if (nextKind === 'sl' && priceVal >= costPrice) priceVal = Math.max(tickUnit, roundToStep(costPrice - tickUnit, stepStr));
      }
      if (nextKind === 'tp') setTpDraft(priceVal);
      else setSlDraft(priceVal);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      dragInfoRef.current = null;
      setDragKind(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'ns-resize';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [dragKind, chart, canvasRef, stepStr, tickUnit, costPrice]);
  interface MarkerRenderItem {
    key: string;
    side: 'buy' | 'sell';
    x: number;
    y: number;
    price: number;
    qty: number;
    count: number;
    ts: number;
  }

  const markerNodes: MarkerRenderItem[] = useMemo(() => {
    void geomTick;
    if (!chart || !showMarks) return [];
    const el = canvasRef.current;
    const w = el ? el.clientWidth : 0;
    const h = el ? el.clientHeight : 0;
    if (w < 120) return [];
    const grouped = groupFillsByBar(chart, fills, bar);
    const bars = chart.getDataList() || [];
    const lowMap = new Map<number, number>();
    const highMap = new Map<number, number>();
    for (const b of bars) { highMap.set(b.timestamp, b.high); lowMap.set(b.timestamp, b.low); }
    const box = mainPaneBox(chart, h);
    const out: MarkerRenderItem[] = [];
    for (const m of grouped) {
      const x = tsToX(chart, m.ts);
      const baseY = m.side === 'buy' ? priceToY(chart, Math.min(lowMap.get(m.ts) || m.price, m.price)) : priceToY(chart, Math.max(highMap.get(m.ts) || m.price, m.price));
      if (x === null || baseY === null) continue;
      const y = m.side === 'buy' ? baseY + 17 : baseY - 17;
      if (x < 12 || x > w - 72) continue;
      if (y < box.top + 12 || y > box.bottom - 12) continue;
      out.push({ key: m.key, side: m.side, x, y, price: m.price, qty: m.qty, count: m.count, ts: m.ts });
    }
    out.sort((a, b) => a.x - b.x);
    return out.slice(-60);
  }, [chart, canvasRef, showMarks, fills, bar, geomTick]);

  const holderH = canvasRef.current ? canvasRef.current.clientHeight : 0;
  const paneBox = chart ? mainPaneBox(chart, holderH) : { top: 0, bottom: 0 };
  const costY = costPrice > 0 ? priceToY(chart, costPrice) : null;
  const tpY = tpDraft !== null && tpDraft > 0 ? priceToY(chart, tpDraft) : null;
  const slY = slDraft !== null && slDraft > 0 ? priceToY(chart, slDraft) : null;

  const inPane = (y: number | null): boolean =>
    y !== null && chart !== null && y >= paneBox.top + 2 && y <= paneBox.bottom - 2;

  const pnlText = (targetPrice: number): string | null => {
    if (!(targetPrice > 0) || !(costPrice > 0) || !(qtyForPnl > 0)) return null;
    return fmtSignedMoney(estimateClosePnl({ price: targetPrice, entryPx: costPrice, size: qtyForPnl, dir, ins }));
  };

  const openPrefillModal = () => {
    const tpVal = tpDraft !== null && tpDraft > 0 ? tpDraft : undefined;
    const slVal = slDraft !== null && slDraft > 0 ? slDraft : undefined;
    if (pos) {
      setModalTarget({ instId, pos, defaultTpPrice: tpVal, defaultSlPrice: slVal });
    } else {
      setModalTarget({
        instId,
        defaultSide: 'sell',
        defaultSz: spotCost.qty > 0 ? spotCost.qty : undefined,
        defaultTdMode: 'cash',
        defaultTpPrice: tpVal,
        defaultSlPrice: slVal,
      });
    }
  };

  const hasAnyDraft = tpDraft !== null || slDraft !== null;
  const liveHint = liveTpSl.tp > 0 || liveTpSl.sl > 0
    ? `已挂 ${liveTpSl.tp > 0 ? 'TP ' + fmtPrice(liveTpSl.tp, priceDec) : ''}${liveTpSl.tp > 0 && liveTpSl.sl > 0 ? ' / ' : ''}${liveTpSl.sl > 0 ? 'SL ' + fmtPrice(liveTpSl.sl, priceDec) : ''}`
    : '';
  const loadLiveToDraft = () => {
    setTpDraft(liveTpSl.tp > 0 ? liveTpSl.tp : null);
    setSlDraft(liveTpSl.sl > 0 ? liveTpSl.sl : null);
  };

  return (
    <>
      <div className="ov-layer" data-fills={fills.length} data-poscost={costPrice} data-costy={String(costY)} data-tpy={String(tpY)} data-sly={String(slY)} data-box={paneBox.top + ":" + paneBox.bottom}>
        {showMarks && markerNodes.map((m) => (
          <div
            key={m.key}
            className={`ov-mark ${m.side}`}
            style={{ left: m.x, top: m.y, background: m.side === 'buy' ? 'var(--up)' : 'var(--down)' }}
            data-testid={m.side === 'buy' ? 'mark-buy' : 'mark-sell'}
            data-price={m.price.toFixed(8)}
            title={`${m.side === 'buy' ? '买入' : '卖出'} · 均价 ${fmtPrice(m.price, priceDec)} · 数量 ${m.qty.toFixed(8)}${m.count > 1 ? ` · 共 ${m.count} 笔成交` : ''}`}
          >
            {m.side === 'buy' ? 'B' : 'S'}
          </div>
        ))}

        {showLines && inPane(costY) && (
          <OverlayLineView
            kind="cost"
            y={costY as number}
            priceText={fmtPrice(costPrice, priceDec)}
            pnlText={pos ? fmtSignedMoney(pos.upl) : (spotCost.avg > 0 ? pnlText(liveRefPx) : null)}
            onPullStart={startPull}
            liveHint={liveHint}
            onLoadLive={loadLiveToDraft}
          />
        )}

        {showLines && tpDraft !== null && inPane(tpY) && (
          <OverlayLineView
            kind="tp"
            y={tpY as number}
            priceText={fmtPrice(tpDraft, priceDec)}
            pnlText={pnlText(tpDraft)}
            live={false}
            dragging={dragKind === 'tp'}
            onPointerDown={(e) => startDrag('tp', e)}
            onRemove={() => setTpDraft(null)}
          />
        )}

        {showLines && slDraft !== null && inPane(slY) && (
          <OverlayLineView
            kind="sl"
            y={slY as number}
            priceText={fmtPrice(slDraft, priceDec)}
            pnlText={pnlText(slDraft)}
            live={false}
            dragging={dragKind === 'sl'}
            onPointerDown={(e) => startDrag('sl', e)}
            onRemove={() => setSlDraft(null)}
          />
        )}

        {showLines && hasAnyDraft && (
          <div className="ov-draft-bar" data-testid="tp-sl-draft-bar">
            {tpDraft !== null && <span>止盈 <strong className="num up-txt">{fmtPrice(tpDraft, priceDec)}</strong></span>}
            {slDraft !== null && <span>止损 <strong className="num down-txt">{fmtPrice(slDraft, priceDec)}</strong></span>}
            <button className="btn btn-xs btn-primary" onClick={openPrefillModal}>确认挂到交易所</button>
            <button className="btn btn-xs btn-ghost" title="清除图上未提交的止盈止损草稿线" onClick={() => { setTpDraft(null); setSlDraft(null); }}><RotateCcw size={12} /> 清除草稿</button>
          </div>
        )}
      </div>

      <TpSlModal target={modalTarget} onClose={() => setModalTarget(null)} />
    </>
  );
});



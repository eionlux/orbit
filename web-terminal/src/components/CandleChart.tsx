import React, { useEffect, useRef, useState } from 'react';
import { init, dispose, type Chart, type KLineData, type Period, type PeriodType } from 'klinecharts';
import { K_BAR_LIST } from '../state/AppContext';
import { pubGet } from '../lib/okxClient';
import { okxWs } from '../lib/wsClient';
import { decimalsOfStep } from '../lib/format';
import { ChartTradeOverlay } from './ChartTradeOverlay';

const BAR_PERIOD: Record<string, Period> = {
  '1m': { type: 'minute' as PeriodType, span: 1 },
  '3m': { type: 'minute' as PeriodType, span: 3 },
  '5m': { type: 'minute' as PeriodType, span: 5 },
  '15m': { type: 'minute' as PeriodType, span: 15 },
  '30m': { type: 'minute' as PeriodType, span: 30 },
  '1H': { type: 'hour' as PeriodType, span: 1 },
  '2H': { type: 'hour' as PeriodType, span: 2 },
  '4H': { type: 'hour' as PeriodType, span: 4 },
  '6H': { type: 'hour' as PeriodType, span: 6 },
  '12H': { type: 'hour' as PeriodType, span: 12 },
  '1D': { type: 'day' as PeriodType, span: 1 },
  '1W': { type: 'week' as PeriodType, span: 1 },
  '1M': { type: 'month' as PeriodType, span: 1 },
};

const MAIN_INDS = ['MA', 'EMA', 'BOLL'];
const SUB_INDS = ['VOL', 'MACD', 'RSI', 'KDJ'];

function parseCandles(rows: any[]): KLineData[] {
  const out: KLineData[] = [];
  for (const r of rows || []) {
    const ts = Number(r[0]);
    const close = Number(r[4]);
    if (!Number.isFinite(ts) || ts <= 0 || !(close > 0)) continue;
    out.push({
      timestamp: ts,
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close,
      volume: Number(r[5]),
      turnover: Number(r[6]),
    });
  }
  out.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

function chartStyles(theme: 'dark' | 'light') {
  const up = theme === 'dark' ? '#0ecb81' : '#0ba563';
  const down = theme === 'dark' ? '#f6465d' : '#e03131';
  const axisText = theme === 'dark' ? '#9a9a9a' : '#666666';
  const gridLine = theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
  return {
    grid: {
      show: true,
      horizontal: { show: true, color: gridLine, size: 1 },
      vertical: { show: true, color: gridLine, size: 1 },
    },
    candle: {
      bar: {
        upColor: up,
        downColor: down,
        noChangeColor: axisText,
        upBorderColor: up,
        downBorderColor: down,
        noChangeBorderColor: axisText,
        upWickColor: up,
        downWickColor: down,
        noChangeWickColor: axisText,
      },
      priceMark: {
        high: { color: axisText },
        low: { color: axisText },
        last: { upColor: up, downColor: down },
      },
      tooltip: {
        showRule: 'always' as const,
        text: { color: theme === 'dark' ? '#e5e5e5' : '#222222' },
      },
    },
    indicator: {
      lines: [
        { color: theme === 'dark' ? '#f0f0f0' : '#222222', size: 1 },
        { color: theme === 'dark' ? '#a8a8a8' : '#666666', size: 1 },
        { color: theme === 'dark' ? '#707070' : '#999999', size: 1 },
        { color: theme === 'dark' ? '#c8c8c8' : '#444444', size: 1 },
      ] as any,
      bars: [
        { upColor: theme === 'dark' ? 'rgba(14,203,129,0.65)' : 'rgba(11,165,99,0.55)', downColor: theme === 'dark' ? 'rgba(246,70,93,0.65)' : 'rgba(224,49,49,0.55)', noChangeColor: axisText },
      ] as any,
      ohlc: { upColor: up, downColor: down, noChangeColor: axisText },
      lastValueMark: { show: false },
    },
    xAxis: {
      axisLine: { color: theme === 'dark' ? '#262626' : '#e5e5e5', size: 1 },
      tickLine: { color: theme === 'dark' ? '#262626' : '#e5e5e5' },
      tickText: { color: axisText },
    },
    yAxis: {
      axisLine: { color: theme === 'dark' ? '#262626' : '#e5e5e5', size: 1 },
      tickLine: { color: theme === 'dark' ? '#262626' : '#e5e5e5' },
      tickText: { color: axisText },
    },
    separator: { size: 1, color: theme === 'dark' ? '#232323' : '#e5e5e5', fill: true, activeBackgroundColor: '#333333' },
    crosshair: {
      horizontal: { line: { color: axisText }, text: { backgroundColor: theme === 'dark' ? '#2a2a2a' : '#222222', color: '#ffffff' } },
      vertical: { line: { color: axisText }, text: { backgroundColor: theme === 'dark' ? '#2a2a2a' : '#222222', color: '#ffffff' } },
    },
  };
}

interface BarCallbackHolder {
  cb: (data: KLineData) => void;
  instId: string;
  bar: string;
  gen: number;
}

/**
 * Candle chart isolated from global ticker context updates:
 * - Rendered with React.memo and only receives primitive props.
 * - setDataLoader is installed once; setSymbol/setPeriod only when values actually change.
 * - Never calls manual resetData() (setSymbol/setPeriod already reset once); guards stale responses by generation.
 * - Indicators use deterministic IDs and pane IDs so they are never duplicated and survive symbol switches.
 */
export const CandleChart = React.memo(function CandleChart({
  instId,
  tickSz,
  theme,
}: {
  instId: string;
  tickSz: string;
  theme: 'dark' | 'light';
}) {
  const holderRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const barCbRef = useRef<BarCallbackHolder | null>(null);
  const genRef = useRef(0);
  const symbolRef = useRef({ instId, pricePrecision: 2 });
  const barRef = useRef('15m');
  const periodObjRef = useRef<Period>(BAR_PERIOD['15m']);
  const periodKeyRef = useRef<string | null>(null);

  const initCacheRef = useRef<Map<string, { at: number; data: KLineData[] }>>(new Map());

  const [bar, setBar] = useState('15m');
  const [styleMode, setStyleMode] = useState<'candle' | 'area'>('candle');
  const [mainInd, setMainInd] = useState('MA');
  const [subInds, setSubInds] = useState<string[]>(['VOL']);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [chartInst, setChartInst] = useState<Chart | null>(null);
  const [showMarks, setShowMarks] = useState(true);
  const [showLines, setShowLines] = useState(true);

  // 1) Create chart + single DataLoader once on mount
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const chart = init(el, { locale: 'zh-CN', timezone: 'Asia/Shanghai' });
    if (!chart) return;
    chartRef.current = chart;
    setChartInst(chart);
    chart.setOffsetRightDistance(60);
    chart.setBarSpace(9);

    const fetchCandles = (inst: string, b: string, limit: number, after?: string) =>
      pubGet<any>('/api/v5/market/candles', { instId: inst, bar: b, limit: String(limit), after }).then(parseCandles);

    chart.setDataLoader({
      getBars: async (params) => {
        const gen = genRef.current;
        const { instId: curInst } = symbolRef.current;
        const curBar = barRef.current;
        const curPeriod = periodObjRef.current;
        const symTicker = params.symbol?.ticker || curInst;
        const periodMatches =
          params.period?.type === curPeriod.type && params.period?.span === curPeriod.span;
        const isLatest =
          params.type === 'init' || (periodMatches && params.symbol?.ticker === curInst);

        if (params.type === 'backward' || !isLatest) {
          // Newer-than-latest bars arrive via live push; never concat paginated candles.
          params.callback([], { forward: false, backward: false });
          return;
        }

        try {
          if (params.type === 'forward' && params.timestamp) {
            const data = await fetchCandles(symTicker, curBar, 200, String(params.timestamp - 1));
            if (gen !== genRef.current) return;
            const filtered = data.filter((d) => d.timestamp < params.timestamp!);
            params.callback(filtered, { forward: filtered.length >= 200, backward: false });
          } else {
            const key = `${symTicker}|${curBar}`;
            const hit = initCacheRef.current.get(key);
            if (hit && Date.now() - hit.at < 5000) {
              params.callback(hit.data, { forward: hit.data.length >= 200, backward: false });
              setLoadErr(null);
              return;
            }
            const data = await fetchCandles(symTicker, curBar, 200);
            if (gen !== genRef.current) return;
            initCacheRef.current.set(key, { at: Date.now(), data });
            if (initCacheRef.current.size > 20) {
              const oldestKey = initCacheRef.current.keys().next().value;
              if (oldestKey) initCacheRef.current.delete(oldestKey);
            }
            params.callback(data, { forward: data.length >= 200, backward: false });
            setLoadErr(null);
          }
        } catch (e) {
          if (gen !== genRef.current) return;
          setLoadErr(e instanceof Error ? e.message : 'K线加载失败');
          params.callback([], { forward: false, backward: false });
        }
      },
      subscribeBar: (params) => {
        barCbRef.current = {
          cb: params.callback,
          instId: params.symbol.ticker,
          bar: barRef.current,
          gen: genRef.current,
        };
      },
      unsubscribeBar: () => {
        barCbRef.current = null;
      },
    });

    chart.setPeriod(BAR_PERIOD['15m']);
    periodKeyRef.current = '15m';

    return () => {
      dispose(el);
      chartRef.current = null;
      setChartInst(null);
      barCbRef.current = null;
    };
  }, []);

  // 2) Apply monochrome styles only when theme or candle/line mode changes (NOT on symbol change)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const base: any = chartStyles(theme);
    base.candle.type = styleMode === 'area' ? 'area' : 'candle_solid';
    chart.setStyles(base);
  }, [theme, styleMode]);

  // 3) Symbol + period switch: setPeriod/setSymbol only when changed, never extra resetData
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    let cancelled = false;
    const pricePrecision = Math.max(1, Math.min(8, decimalsOfStep(tickSz)));

    // Invalidate previous bar callback & any in-flight request before switching
    genRef.current += 1;
    barCbRef.current = null;
    symbolRef.current = { instId, pricePrecision };
    barRef.current = bar;

    const prevSymbol = chart.getSymbol();
    const symbolChanged = prevSymbol?.ticker !== instId || prevSymbol?.pricePrecision !== pricePrecision;
    const periodChanged = periodKeyRef.current !== bar;
    periodKeyRef.current = bar;
    periodObjRef.current = BAR_PERIOD[bar] || { type: 'minute', span: 15 };

    // Order matters on first load: setPeriod while symbol is null is a no-op load; setSymbol then triggers one load.
    // setPeriod and setSymbol each trigger their own single resetData internally — never call resetData again.
    if (periodChanged) chart.setPeriod(periodObjRef.current);
    if (symbolChanged) chart.setSymbol({ ticker: instId, pricePrecision, volumePrecision: 4 });

    // Live candle updates: WS push (throttled 200ms, trailing edge) + REST fallback when WS is down
    const pushLastCandle = (k: KLineData) => {
      const h = barCbRef.current;
      if (!h || h.gen !== genRef.current || h.instId !== instId || h.bar !== bar) return;
      h.cb(k);
    };

    let pendingCandle: KLineData | null = null;
    let lastPushTs = 0;
    let flushTimer: number | null = null;

    const flushPending = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      const k = pendingCandle;
      pendingCandle = null;
      lastPushTs = Date.now();
      if (k && !cancelled) pushLastCandle(k);
    };

    const handleLive = (arr: any[]) => {
      if (!arr || !arr.length) return;
      const k = parseCandles([arr[0]])[0];
      if (!k || cancelled) return;
      pendingCandle = k;
      const elapsed = Date.now() - lastPushTs;
      if (elapsed >= 200) {
        flushPending();
      } else if (flushTimer === null) {
        flushTimer = window.setTimeout(flushPending, 200 - elapsed);
      }
    };

    const unsub = okxWs.subscribe(`candle${bar}`, instId, (_a, data) => handleLive(data));

    const pollTimer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || okxWs.isConnected() || cancelled) return;
      try {
        const rows = await pubGet<any>('/api/v5/market/candles', { instId, bar, limit: '3' });
        const data = parseCandles(rows);
        if (data.length && !cancelled) pushLastCandle(data[data.length - 1]);
      } catch { /* next tick retries */ }
    }, 8000);

    return () => {
      cancelled = true;
      unsub();
      window.clearInterval(pollTimer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
    };
  }, [instId, bar, tickSz]);

  // 4) Indicators sync with deterministic id + paneId; survives symbol/period changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const m of MAIN_INDS) {
      if (m === mainInd) {
        chart.createIndicator({ name: m, id: 'main_overlay', paneId: 'candle_pane' }, true);
      } else {
        chart.removeIndicator({ name: m });
      }
    }
    if (mainInd === 'NONE') chart.removeIndicator({ paneId: 'candle_pane' });
    for (const s of SUB_INDS) {
      if (subInds.includes(s)) {
        chart.createIndicator({ name: s, id: `sub_${s}`, paneId: `pane_${s}` }, false);
      } else {
        chart.removeIndicator({ name: s });
      }
    }
  }, [mainInd, subInds]);

  const toggleSub = (s: string) => setSubInds((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%' }}>
      <div className="chart-toolbar">
        <div className="flex gap4 nowrap">
          {K_BAR_LIST.map((b) => (
            <button key={b.bar} className={`bar-btn ${bar === b.bar ? 'active' : ''}`} onClick={() => setBar(b.bar)}>{b.label}</button>
          ))}
          <span className="txt-3" style={{ margin: '0 3px' }}>|</span>
          <button className={`bar-btn ${styleMode === 'candle' ? 'active' : ''}`} onClick={() => setStyleMode('candle')} title="交易所蜡烛图（红绿涨跌）">K线</button>
          <button className={`bar-btn ${styleMode === 'area' ? 'active' : ''}`} onClick={() => setStyleMode('area')}>折线</button>
          <span className="txt-3" style={{ margin: '0 3px' }}>|</span>
          <button className={`bar-btn ${showMarks ? 'active' : ''}`} onClick={() => setShowMarks((v) => !v)} title="显示当前交易对的买入(B绿)/卖出(S红)成交点（现货与永续均支持）">买卖点</button>
          <button className={`bar-btn ${showLines ? 'active' : ''}`} onClick={() => setShowLines((v) => !v)} title="显示持仓/现货买入成本线与可上下拖拽的止盈止损线">成本止盈</button>
        </div>
        <div className="flex gap4 nowrap">
          <select className="select" style={{ width: 'auto', padding: '2px 6px', fontSize: 11.5 }} value={mainInd} onChange={(e) => setMainInd(e.target.value)}>
            {MAIN_INDS.map((m) => <option key={m} value={m}>{m}</option>)}
            <option value="NONE">无叠加</option>
          </select>
          {SUB_INDS.map((s) => (
            <button key={s} className={`bar-btn ${subInds.includes(s) ? 'active' : ''}`} onClick={() => toggleSub(s)}>{s}</button>
          ))}
        </div>
      </div>
      <div className="chart-holder">
        {loadErr && <div className="state-box" style={{ position: 'absolute', top: 8, left: 0, right: 0, zIndex: 5, color: 'var(--text-1)' }}>K线异常：{loadErr}（下次切换或网络恢复后自动重试）</div>}
        <div ref={holderRef} className="chart-canvas" />
        <ChartTradeOverlay chart={chartInst} canvasRef={holderRef} instId={instId} tickSz={tickSz} bar={bar} showMarks={showMarks} showLines={showLines} />
      </div>
    </div>
  );
});


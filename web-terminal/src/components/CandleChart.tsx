import React, { useEffect, useRef, useState } from 'react';
import { init, dispose, type Chart, type KLineData, type Period, type PeriodType } from 'klinecharts';
import { K_BAR_LIST, useApp } from '../state/AppContext';
import { pubGet } from '../lib/okxClient';
import { okxWs } from '../lib/wsClient';
import { decimalsOfStep } from '../lib/format';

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
  const bg = theme === 'dark' ? '#121212' : '#ffffff';
  const up = theme === 'dark' ? '#f2f2f2' : '#111111';
  const downBody = bg;
  const border = theme === 'dark' ? '#b8b8b8' : '#111111';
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
        downColor: downBody,
        noChangeColor: axisText,
        upBorderColor: up,
        downBorderColor: border,
        noChangeBorderColor: axisText,
        upWickColor: up,
        downWickColor: border,
        noChangeWickColor: axisText,
      },
      priceMark: {
        high: { color: axisText },
        low: { color: axisText },
        last: { upColor: up, downColor: border },
      },
      tooltip: {
        showRule: 'always' as const,
        text: { color: theme === 'dark' ? '#e5e5e5' : '#222222' },
      },
    },
    indicator: {
      lines: [
        { color: theme === 'dark' ? '#f0f0f0' : '#111111', size: 1 },
        { color: theme === 'dark' ? '#9c9c9c' : '#555555', size: 1 },
        { color: theme === 'dark' ? '#666666' : '#888888', size: 1 },
        { color: theme === 'dark' ? '#c8c8c8' : '#333333', size: 1 },
      ] as any,
      bars: [
        { upColor: theme === 'dark' ? 'rgba(242,242,242,0.75)' : 'rgba(0,0,0,0.75)', downColor: 'rgba(130,130,140,0.45)', noChangeColor: axisText },
      ] as any,
      ohlc: { upColor: up, downColor: downBody, noChangeColor: axisText },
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
      horizontal: { line: { color: axisText }, text: { backgroundColor: theme === 'dark' ? '#2a2a2a' : '#222222', color: theme === 'dark' ? '#fff' : '#fff' } },
      vertical: { line: { color: axisText }, text: { backgroundColor: theme === 'dark' ? '#2a2a2a' : '#222222', color: '#fff' } },
    },
  };
}

export function CandleChart({ instId, tickSz }: { instId: string; tickSz: string }) {
  const { theme } = useApp();
  const holderRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const barCbRef = useRef<((data: KLineData) => void) | null>(null);
  const [bar, setBar] = useState('15m');
  const [styleMode, setStyleMode] = useState<'candle' | 'area'>('candle');
  const [mainInd, setMainInd] = useState('MA');
  const [subInds, setSubInds] = useState<string[]>(['VOL']);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  // Create chart once
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const chart = init(el, { locale: 'zh-CN', timezone: 'Asia/Shanghai' });
    if (!chart) return;
    chartRef.current = chart;
    chart.setOffsetRightDistance(64);
    chart.setBarSpace(7);
    const ro = new ResizeObserver(() => { try { chart.resize(); } catch { /* noop */ } });
    ro.observe(el);
    return () => {
      ro.disconnect();
      dispose(el);
      chartRef.current = null;
    };
  }, []);

  // Apply monochrome styles when theme or candle style changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const base: any = chartStyles(theme);
    if (styleMode === 'area') base.candle.type = 'area';
    else base.candle.type = 'candle_solid';
    chart.setStyles(base);
  }, [theme, styleMode, instId]);

  // Symbol + period + DataLoader
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    let cancelled = false;
    const pricePrecision = Math.max(1, Math.min(8, decimalsOfStep(tickSz)));
    chart.setSymbol({ ticker: instId, pricePrecision, volumePrecision: 4 });

    const fetchCandles = async (limit: number, after?: string) => {
      const rows = await pubGet<any>('/api/v5/market/candles', { instId, bar, limit: String(limit), after });
      return parseCandles(rows);
    };

    chart.setDataLoader({
      getBars: async (params) => {
        try {
          if (params.type === 'forward' && params.timestamp) {
            // OKX `after` returns bars strictly earlier than the timestamp (verified live)
            const data = await fetchCandles(200, String(params.timestamp - 1));
            if (!cancelled) params.callback(data.filter((d) => d.timestamp < params.timestamp!), data.length >= 200);
          } else {
            const data = await fetchCandles(200);
            if (!cancelled) { params.callback(data, true); window.setTimeout(() => { try { chart.setBarSpace(9); chart.setOffsetRightDistance(60); } catch {} }, 120); }
          }
          if (!cancelled) setLoadErr(null);
        } catch (e) {
          if (!cancelled) {
            setLoadErr(e instanceof Error ? e.message : 'K线加载失败');
            params.callback([], false);
          }
        }
      },
      subscribeBar: (params) => {
        barCbRef.current = params.callback;
      },
      unsubscribeBar: () => {
        barCbRef.current = null;
      },
    });

    chart.setSymbol({ ticker: instId, pricePrecision, volumePrecision: 4 });
    chart.setPeriod(BAR_PERIOD[bar] || { type: 'minute', span: 15 });
    chart.resetData();

    // Live candle updates: WS push + 6s REST fallback
    const handleLive = (arr: any[]) => {
      if (!arr || !arr.length || !barCbRef.current) return;
      const k = parseCandles([arr[0]])[0];
      if (k) barCbRef.current(k);
    };
    const unsub = okxWs.subscribe(`candle${bar}`, instId, (_a, data) => handleLive(data));

    const pollTimer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || okxWs.isConnected()) return;
      try {
        const data = await fetchCandles(3);
        if (barCbRef.current && data.length) barCbRef.current(data[data.length - 1]);
      } catch { /* next tick retries */ }
    }, 6000);

    return () => {
      cancelled = true;
      unsub();
      clearInterval(pollTimer);
      barCbRef.current = null;
    };
  }, [instId, bar, tickSz]);

  // Indicators sync
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const m of MAIN_INDS) {
      if (m === mainInd) chart.createIndicator({ name: m }, true);
      else chart.removeIndicator({ name: m });
    }
    for (const s of SUB_INDS) {
      if (subInds.includes(s)) chart.createIndicator({ name: s }, false);
      else chart.removeIndicator({ name: s });
    }
  }, [mainInd, subInds, instId]);

  const toggleSub = (s: string) => setSubInds((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%' }}>
      <div className="chart-toolbar">
        <div className="flex gap4 wrap">
          {K_BAR_LIST.map((b) => (
            <button key={b.bar} className={`bar-btn ${bar === b.bar ? 'active' : ''}`} onClick={() => setBar(b.bar)}>{b.label}</button>
          ))}
          <span className="txt-3" style={{ margin: '0 3px' }}>|</span>
          <button className={`bar-btn ${styleMode === 'candle' ? 'active' : ''}`} onClick={() => setStyleMode('candle')} title="黑白蜡烛（阳线实心/阴线空心）">K线</button>
          <button className={`bar-btn ${styleMode === 'area' ? 'active' : ''}`} onClick={() => setStyleMode('area')}>折线</button>
        </div>
        <div className="flex gap4 wrap">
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
        {loadErr && <div className="state-box" style={{ position: 'absolute', top: 8, left: 0, right: 0, zIndex: 5, color: 'var(--text-1)' }}>K线异常：{loadErr}（稍后自动重试）</div>}
        <div ref={holderRef} className="chart-canvas" />
      </div>
    </div>
  );
}

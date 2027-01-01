import React, { useEffect, useMemo, useState } from 'react';
import { Search, Star, X, RefreshCw, ChevronDown, Layers } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { CandleChart } from '../components/CandleChart';
import { OrderBook } from '../components/OrderBook';
import { OrderTicket } from '../components/OrderTicket';
import { Modal } from '../components/Modal';
import { TpSlModal, TpSlTarget } from '../components/TpSlModal';
import { CloseModal } from '../components/CloseModal';
import { AmendOrderModal, cancelOrderById, executeReverse, TpSlSummaryBox } from '../components/OrderActions';
import { changePct, decimalsOfStep, fmtMoney, fmtPct, fmtPrice, fmtQty, fmtSignedMoney, shortInst, timeStr, turnoverInUsdt } from '../lib/format';
import { privPost } from '../lib/okxClient';
import { AlgoOrder, OrderRec, Position } from '../types';

const LAYOUT_KEY = 'orbit_terminal_layout_v1';
const DEFAULT_LAYOUT = { syms: 220, book: 252, ticket: 306, bottom: 236 };
type LayoutCfg = typeof DEFAULT_LAYOUT;

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function loadLayout(): LayoutCfg {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
    return {
      syms: clampNum(Number(raw.syms) || DEFAULT_LAYOUT.syms, 170, 380),
      book: clampNum(Number(raw.book) || DEFAULT_LAYOUT.book, 200, 420),
      ticket: clampNum(Number(raw.ticket) || DEFAULT_LAYOUT.ticket, 270, 480),
      bottom: clampNum(Number(raw.bottom) || DEFAULT_LAYOUT.bottom, 150, 620),
    };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function TradePage() {
  const app = useApp();
  const {
    instruments, tickers, markPrices, selectedInstId, setSelectedInstId, watchlist, toggleWatch,
    positions, pendingOrders, pendingAlgos, historyOrders, historyLoading, historyError, loadHistory,
    fills, fillsLoading, loadFills, activeCred, account, accountReady, accountError, refreshAccount, refreshAlgos,
    notify, confirmAction, navigate, wsConnected,
  } = app;

  const [symTab, setSymTab] = useState<'fav' | 'SPOT' | 'SWAP'>('SPOT');
  const [symSearch, setSymSearch] = useState('');
  const [symSort, setSymSort] = useState<'vol' | 'chg'>('vol');
  const [pickedPrice, setPickedPrice] = useState<{ px: string; nonce: number } | null>(null);
  const [bottomTab, setBottomTab] = useState<'orders' | 'positions' | 'algos' | 'history' | 'fills'>('orders');
  const [posFilterInstOnly, setPosFilterInstOnly] = useState(false);

  const [amendOrder, setAmendOrder] = useState<OrderRec | null>(null);
  const [tpSlTarget, setTpSlTarget] = useState<TpSlTarget | null>(null);
  const [closePos, setClosePos] = useState<Position | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [layout, setLayout] = useState<LayoutCfg>(loadLayout);
  const [dragging, setDragging] = useState<string | null>(null);

  // Persist panel sizes (debounced so dragging never janks)
  useEffect(() => {
    const t = window.setTimeout(() => {
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* storage full */ }
    }, 250);
    return () => window.clearTimeout(t);
  }, [layout]);

  const startResize = (kind: 'syms' | 'book' | 'ticket' | 'bottom', e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startVal = layout[kind];
    setDragging(kind);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = kind === 'bottom' ? 'row-resize' : 'col-resize';

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      setLayout((prev) => {
        if (kind === 'syms') return { ...prev, syms: clampNum(startVal + dx, 170, 380) };
        if (kind === 'book') return { ...prev, book: clampNum(startVal - dx, 200, 420) };
        if (kind === 'ticket') return { ...prev, ticket: clampNum(startVal - dx, 270, 480) };
        const maxBottom = Math.max(220, window.innerHeight - 340);
        return { ...prev, bottom: clampNum(startVal - dy, 150, maxBottom) };
      });
    };
    const onUp = () => {
      setDragging(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const ins = instruments[selectedInstId];
  const ticker = tickers[selectedInstId];
  const last = ticker?.last || 0;
  const chg = changePct(last, ticker?.open24h || 0);
  const flat = Math.abs(chg) < 0.005;
  const tickDec = ins?.priceDecimals ?? 2;

  const sideList = useMemo(() => {
    const q = symSearch.trim().toUpperCase();
    const all = Object.values(instruments);
    const filtered = all.filter((i) => {
      if (symTab === 'fav') return watchlist.includes(i.instId);
      return i.instType === symTab;
    }).filter((i) => !q || i.instId.includes(q) || i.base.includes(q));
    filtered.sort((a, b) => {
      if (symSort === 'chg') return changePct(tickers[b.instId]?.last || 0, tickers[b.instId]?.open24h || 0) - changePct(tickers[a.instId]?.last || 0, tickers[a.instId]?.open24h || 0);
      return turnoverInUsdt(b.quote, tickers[b.instId]?.volCcy24h || 0, tickers) - turnoverInUsdt(a.quote, tickers[a.instId]?.volCcy24h || 0, tickers);
    });
    return filtered.slice(0, 250);
  }, [instruments, symTab, symSearch, symSort, watchlist, tickers]);

  const pickerList = useMemo(() => {
    const q = pickerSearch.trim().toUpperCase();
    return Object.values(instruments).filter((i) => !q || i.instId.includes(q) || i.base.includes(q)).slice(0, 300);
  }, [instruments, pickerSearch]);

  const filteredPending = posFilterInstOnly ? pendingOrders.filter((o) => o.instId === selectedInstId) : pendingOrders;
  const filteredPos = posFilterInstOnly ? positions.filter((p) => p.instId === selectedInstId) : positions;
  const filteredAlgos = posFilterInstOnly ? pendingAlgos.filter((a) => a.instId === selectedInstId) : pendingAlgos;

  const cancelAll = async () => {
    if (!activeCred) return notify('info', '请先绑定 API 账户（右上角设置）');
    if (!pendingOrders.length) return notify('info', '当前没有可撤销的挂单');
    const ok = await confirmAction({
      title: '一键撤销全部当前挂单',
      lines: [['待撤委托数量', `${pendingOrders.length} 笔`], '将同时撤销现货与合约普通挂单（不撤销止盈止损策略单，策略单请在「策略委托」页撤销）。'],
      confirmText: '全部撤单',
    });
    if (!ok) return;
    try {
      await Promise.allSettled([
        privPost(activeCred, '/api/v5/trade/cancel-all-orders', { instType: 'SPOT' }),
        privPost(activeCred, '/api/v5/trade/cancel-all-orders', { instType: 'SWAP' }),
      ]);
      notify('success', '已发送一键撤单指令');
      refreshAccount(true);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '一键撤单失败');
    }
  };

  const cancelAlgo = async (a: AlgoOrder) => {
    if (!activeCred) return notify('info', '请先绑定 API 账户（右上角设置）');
    const ok = await confirmAction({ title: '撤销策略单', lines: [[`交易对`, a.instId], ['数量', a.sz || a.closeFraction || '--'], ['止盈 / 止损', `${a.tpTriggerPx || '--'} / ${a.slTriggerPx || '--'}`]], confirmText: '撤销策略' });
    if (!ok) return;
    try {
      await privPost(activeCred, '/api/v5/trade/cancel-algos', [{ instId: a.instId, algoId: a.algoId }]);
      notify('success', '策略单已撤销');
      refreshAlgos();
      refreshAccount(true);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '撤销策略失败');
    }
  };

  return (
    <div className="terminal-shell">
      {accountError && (
        <div className="error-banner" style={{ margin: '8px 12px 0', padding: '7px 12px' }}>
          <div className="flex gap8 wrap" style={{ fontSize: 12 }}><strong>账户接口异常：</strong><span>{accountError}</span><span className="txt-3">（行情功能不受影响；请检查 API 权限与 IP 白名单 187.53.92.63）</span></div>
          <div className="flex gap6"><button className="btn btn-xs" onClick={() => refreshAccount(true)}>重试</button><button className="btn btn-xs" onClick={() => navigate('settings')}>API 设置</button></div>
        </div>
      )}

      <div
        className="terminal-grid"
        style={{
          '--col-syms': `${layout.syms}px`,
          '--col-book': `${layout.book}px`,
          '--col-ticket': `${layout.ticket}px`,
        } as React.CSSProperties}
      >
        {/* Draggable column borders (double-click resets to default) */}
        <div
          className={`col-resizer resizer-syms ${dragging === 'syms' ? 'dragging' : ''}`}
          title="按住左右拖动调整交易对列表宽度，双击恢复默认"
          onPointerDown={(e) => startResize('syms', e)}
          onDoubleClick={() => setLayout((p) => ({ ...p, syms: DEFAULT_LAYOUT.syms }))}
        />
        <div
          className={`col-resizer resizer-book ${dragging === 'book' ? 'dragging' : ''}`}
          title="按住左右拖动调整盘口宽度，双击恢复默认"
          onPointerDown={(e) => startResize('book', e)}
          onDoubleClick={() => setLayout((p) => ({ ...p, book: DEFAULT_LAYOUT.book }))}
        />
        <div
          className={`col-resizer resizer-ticket ${dragging === 'ticket' ? 'dragging' : ''}`}
          title="按住左右拖动调整下单区宽度，双击恢复默认"
          onPointerDown={(e) => startResize('ticket', e)}
          onDoubleClick={() => setLayout((p) => ({ ...p, ticket: DEFAULT_LAYOUT.ticket }))}
        />
        {/* Left symbol sidebar */}
        <aside className="syms-col">
          <div style={{ padding: '10px 10px 8px' }}>
            <div className="input-wrap mb8">
              <input className="input" style={{ padding: '6px 9px', fontSize: 12 }} placeholder="搜索交易对 / 币种" value={symSearch} onChange={(e) => setSymSearch(e.target.value)} />
              {symSearch ? (
                <button className="btn btn-ghost btn-xs" onClick={() => setSymSearch('')} style={{ padding: '4px 6px' }}><X size={13} /></button>
              ) : (
                <span className="input-suffix"><Search size={13} /></span>
              )}
            </div>
            <div className="seg mb8" style={{ width: '100%', display: 'flex' }}>
              <button className={`seg-btn grow ${symTab === 'fav' ? 'active' : ''}`} style={{ textAlign: 'center', padding: '4px 4px', fontSize: 11.5 }} onClick={() => setSymTab('fav')}>自选</button>
              <button className={`seg-btn grow ${symTab === 'SPOT' ? 'active' : ''}`} style={{ textAlign: 'center', padding: '4px 4px', fontSize: 11.5 }} onClick={() => setSymTab('SPOT')}>现货</button>
              <button className={`seg-btn grow ${symTab === 'SWAP' ? 'active' : ''}`} style={{ textAlign: 'center', padding: '4px 4px', fontSize: 11.5 }} onClick={() => setSymTab('SWAP')}>永续</button>
            </div>
            <div className="between txt-3" style={{ fontSize: 11, padding: '0 2px' }}>
              <span>交易对</span>
              <span className="flex gap6"><button className={`bar-btn ${symSort === 'vol' ? 'active' : ''}`} onClick={() => setSymSort('vol')}>额</button><button className={`bar-btn ${symSort === 'chg' ? 'active' : ''}`} onClick={() => setSymSort('chg')}>涨幅</button></span>
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            {sideList.length === 0 ? <div className="state-box">{symTab === 'fav' && !symSearch ? '暂无自选，去现货/永续点 ★ 添加' : '未找到匹配交易对'}</div> : sideList.map((s) => {
              const t = tickers[s.instId];
              const c = changePct(t?.last || 0, t?.open24h || 0);
              const isSel = s.instId === selectedInstId;
              return (
                <div key={s.instId} className={`sym-row ${isSel ? 'active' : ''}`} onClick={() => setSelectedInstId(s.instId)}>
                  <div className="flex gap4">
                    <Star size={11} fill={watchlist.includes(s.instId) ? 'currentColor' : 'none'} className={watchlist.includes(s.instId) ? 'txt-1' : 'txt-3'} onClick={(e) => { e.stopPropagation(); toggleWatch(s.instId); }} />
                    <div className="truncate">
                      <div style={{ fontWeight: isSel ? 700 : 600 }}>{s.base}<span className="txt-3" style={{ fontWeight: 400, fontSize: 10 }}>/{s.quote}</span></div>
                      {s.instType === 'SWAP' && <span className="txt-3" style={{ fontSize: 10 }}>永续</span>}
                    </div>
                  </div>
                  <div className="price" style={{ textAlign: 'right', fontWeight: 600 }}>{fmtPrice(t?.last, s.priceDecimals)}</div>
                  <div className={`price ${Math.abs(c) < 0.005 ? 'txt-3' : c > 0 ? 'up-txt' : 'down-txt'}`} style={{ textAlign: 'right', fontWeight: Math.abs(c) < 0.005 ? 400 : 600 }}>
                    {Math.abs(c) < 0.005 ? '0.00%' : `${c > 0 ? '+' : ''}${c.toFixed(2)}%`}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center chart + bottom panel */}
        <div className="center-col">
          <div className="inst-bar">
            <div className="flex gap8" style={{ minWidth: 180 }}>
              <Star size={16} style={{ cursor: 'pointer', flexShrink: 0 }} fill={watchlist.includes(selectedInstId) ? 'currentColor' : 'none'} className={watchlist.includes(selectedInstId) ? 'txt-1' : 'txt-3'} onClick={() => toggleWatch(selectedInstId)} />
              <div>
                <div className="flex gap6">
                  <button className="btn btn-ghost" style={{ padding: 0, fontSize: 16, fontWeight: 800 }} onClick={() => setPickerOpen(true)} title="点击切换交易对">
                    {shortInst(selectedInstId)} <ChevronDown size={14} />
                  </button>
                  <span className="tag tag-muted">{selectedInstId.endsWith('-SWAP') ? '永续' : '现货'}</span>
                </div>
                <div className="muted" style={{ fontSize: 11 }}>{selectedInstId.endsWith('-SWAP') ? `永续合约 · 面值 ${ins?.contractValue ?? '-'} ${ins?.base || ''}` : `现货交易 · 最小步长 ${ins?.tickSz || '-'}`}</div>
              </div>
            </div>

            <div>
              <div className="inst-last price" style={{ color: 'var(--text-1)' }}>{last > 0 ? fmtPrice(last, tickDec) : '--'}</div>
              <div className={`price ${flat ? 'txt-3' : chg > 0 ? 'up-txt' : 'down-txt'}`} style={{ fontWeight: 700 }}>
                {flat ? '0.00%（平盘）' : `${chg > 0 ? '▲ +' : '▼ -'}${Math.abs(chg).toFixed(2)}%`}
              </div>
            </div>

            {selectedInstId.endsWith('-SWAP') && (
              <div><div className="inst-stat-label">标记价格</div><div className="inst-stat-val price">{fmtPrice(markPrices[selectedInstId] || last, tickDec)}</div></div>
            )}
            <div><div className="inst-stat-label">24H最高</div><div className="inst-stat-val price">{fmtPrice(ticker?.high24h, tickDec)}</div></div>
            <div><div className="inst-stat-label">24H最低</div><div className="inst-stat-val price">{fmtPrice(ticker?.low24h, tickDec)}</div></div>
            <div><div className="inst-stat-label">24H量({ins?.base || ''})</div><div className="inst-stat-val price">{fmtQty(ticker?.vol24h, 2)}</div></div>
            <div><div className="inst-stat-label">24H成交额({ins?.quote || 'USDT'})</div><div className="inst-stat-val price">{fmtMoney(ticker?.volCcy24h, 0)}</div></div>

            <div style={{ marginLeft: 'auto' }} className="flex gap8">
              <span className="ws-badge" title={wsConnected ? 'WebSocket 实时推送已连接' : 'WebSocket 未连接，当前使用 REST 轮询'}><span className={`dot ${wsConnected ? 'dot-solid' : 'dot-hollow'}`} />{wsConnected ? 'WS实时' : 'REST轮询'}</span>
              <button className="btn btn-sm btn-outline" onClick={() => setPickerOpen(true)}><Layers size={13} /> 切换交易对</button>
            </div>
          </div>

          <CandleChart instId={selectedInstId} tickSz={ins?.tickSz || '0.01'} theme={app.theme} />

          <div className={`row-resizer ${dragging === 'bottom' ? 'dragging' : ''}`} title="按住上下拖动调整图表与委托区高度，双击恢复默认" onPointerDown={(e) => startResize('bottom', e)} onDoubleClick={() => setLayout((p) => ({ ...p, bottom: DEFAULT_LAYOUT.bottom }))} />
          {/* Bottom account panel */}
          <div className="bottom-panel" style={{ height: layout.bottom }}>
            <div className="bottom-panel-head">
              <div className="tabs-line" style={{ borderBottom: 'none' }}>
                <button className={`tab-line-btn ${bottomTab === 'orders' ? 'active' : ''}`} onClick={() => setBottomTab('orders')}>当前委托<span className="count-pill">{pendingOrders.length}</span></button>
                <button className={`tab-line-btn ${bottomTab === 'positions' ? 'active' : ''}`} onClick={() => setBottomTab('positions')}>当前仓位<span className="count-pill">{positions.length}</span></button>
                <button className={`tab-line-btn ${bottomTab === 'algos' ? 'active' : ''}`} onClick={() => setBottomTab('algos')}>策略委托<span className="count-pill">{pendingAlgos.length}</span></button>
                <button className={`tab-line-btn ${bottomTab === 'history' ? 'active' : ''}`} onClick={() => { setBottomTab('history'); loadHistory(); }}>历史委托</button>
                <button className={`tab-line-btn ${bottomTab === 'fills' ? 'active' : ''}`} onClick={() => { setBottomTab('fills'); loadFills(); }}>历史成交</button>
              </div>
              <div className="flex gap6">
                <label className="flex gap4 muted" style={{ fontSize: 11, cursor: 'pointer' }}>
                  <input type="checkbox" checked={posFilterInstOnly} onChange={(e) => setPosFilterInstOnly(e.target.checked)} />只看当前交易对
                </label>
                {bottomTab === 'orders' && <button className="btn btn-xs" onClick={cancelAll}>一键撤单</button>}
                <button className="btn btn-xs btn-ghost" title="刷新" onClick={() => { refreshAccount(true); refreshAlgos(); if (bottomTab === 'history') loadHistory(); }}><RefreshCw size={12} className={app.accountLoading ? 'spin' : ''} /></button>
              </div>
            </div>

            <div className="bottom-panel-body">
              {!activeCred ? (
                <div className="state-box flex" style={{ flexDirection: 'column', gap: 10, padding: '28px 16px' }}>
                  <span>绑定 API 账户后即可自动查看委托、仓位、资产与交易操作</span>
                  <div className="flex gap8"><button className="btn btn-primary btn-sm" onClick={() => navigate('settings')}>添加 / 管理 API 账户</button><button className="btn btn-sm" onClick={() => app.navigate('markets')}>先逛逛行情</button></div>
                </div>
              ) : bottomTab === 'orders' ? (
                filteredPending.length === 0 ? <div className="state-box">暂无当前挂单</div> : (
                  <table className="table">
                    <thead><tr><th>时间</th><th>交易对</th><th>方向 / 类型</th><th>委托价格</th><th>委托数量</th><th>已成交</th><th>状态</th><th>操作</th></tr></thead>
                    <tbody>
                      {filteredPending.map((o) => (
                        <tr key={o.ordId}>
                          <td className="muted">{timeStr(o.cTime)}</td>
                          <td><button className="btn btn-ghost btn-xs" style={{ fontWeight: 700 }} onClick={() => setSelectedInstId(o.instId)}>{shortInst(o.instId)}</button></td>
                          <td><span className={`tag ${o.side === 'buy' ? 'tag-buy' : 'tag-sell'}`}>{o.side === 'buy' ? '买入/做多' : '卖出/做空'}</span> <span className="muted">{o.ordType === 'market' ? '市价' : '限价'}</span></td>
                          <td className="price">{o.px ? fmtPrice(o.px, instruments[o.instId]?.priceDecimals) : '市价'}</td>
                          <td className="num">{fmtQty(o.sz, 8)}</td>
                          <td className="num">{fmtQty(o.accFillSz || '0', 8)}</td>
                          <td><span className="tag tag-muted">{o.state === 'live' ? '委托中' : o.state === 'partially_filled' ? '部分成交' : o.state}</span></td>
                          <td>
                            <div className="flex gap4" style={{ justifyContent: 'flex-end' }}>
                              {o.ordType === 'limit' && <button className="btn btn-xs" onClick={() => setAmendOrder(o)}>改单</button>}
                              <button className="btn btn-xs" onClick={() => cancelOrderById(app, o)}>撤单</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : bottomTab === 'positions' ? (
                filteredPos.length === 0 ? <div className="state-box">暂无持仓</div> : (
                  <table className="table" style={{ minWidth: 1180 }}>
                    <thead><tr><th>交易对 / 方向</th><th>持仓量</th><th>开仓均价</th><th>标记价格</th><th>预估强平</th><th>未实现盈亏 / 保证金收益率</th><th>止盈止损（具体价格与预估盈亏）</th><th>操作</th></tr></thead>
                    <tbody>
                      {filteredPos.map((p) => {
                        const pIns = instruments[p.instId];
                        const long = p.posSide === 'long' || (p.posSide === 'net' && p.pos > 0);
                        const dec = pIns?.priceDecimals ?? 2;
                        const roe = p.margin > 0 ? (p.upl / p.margin) * 100 : p.uplRatio * 100;
                        const flatUpl = Math.abs(p.upl) < 0.005;
                        return (
                          <tr key={`${p.instId}-${p.posSide}`}>
                            <td>
                              <div className="pos-title-wrap">
                                <button className="btn btn-ghost btn-xs" style={{ fontWeight: 800, padding: '0 3px' }} onClick={() => setSelectedInstId(p.instId)}>{shortInst(p.instId)}</button>
                                <span className="tag tag-muted">{p.instType === 'SPOT' ? '现货杠杆' : '永续'}</span>
                                <span className={long ? 'tag tag-buy' : 'tag tag-sell'}>{long ? '多' : '空'}</span>
                                <span className="tag tag-muted">{fmtQty(p.lever, 0)}x</span>
                              </div>
                            </td>
                            <td className="num">{fmtQty(Math.abs(p.pos), 6)}</td>
                            <td className="price">{fmtPrice(p.avgPx, dec)}</td>
                            <td className="price">{fmtPrice(p.markPx || tickers[p.instId]?.last, dec)}</td>
                            <td className="price">{p.liqPx > 0 ? fmtPrice(p.liqPx, dec) : '--'}</td>
                            <td>
                              <div className="num-strong" style={{ fontWeight: flatUpl ? 400 : 700, color: flatUpl ? 'var(--text-2)' : p.upl >= 0 ? 'var(--up)' : 'var(--down)' }}>{flatUpl ? '0.00' : fmtSignedMoney(p.upl)} USD</div>
                              <div className="muted" style={{ fontSize: 11, color: flatUpl ? undefined : p.upl >= 0 ? 'var(--up)' : 'var(--down)' }}>保证金收益率 {flatUpl ? '0.00%' : fmtPct(roe)}</div>
                            </td>
                            <td><TpSlSummaryBox pos={p} compact onOpen={() => setTpSlTarget({ instId: p.instId, pos: p })} /></td>
                            <td>
                              <div className="flex gap4 wrap" style={{ justifyContent: 'flex-end', minWidth: 180 }}>
                                <button className="btn btn-xs" onClick={() => setTpSlTarget({ instId: p.instId, pos: p })}>止盈止损</button>
                                <button className="btn btn-xs" onClick={() => setClosePos(p)}>平仓</button>
                                {p.instId.endsWith('-SWAP') && <button className="btn btn-xs btn-outline" title="先平掉当前仓位，再立即反向开仓（非普通平仓）" onClick={() => executeReverse(app, p)}>反手</button>}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              ) : bottomTab === 'algos' ? (
                filteredAlgos.length === 0 ? <div className="state-box">暂无生效中的策略委托</div> : (
                  <table className="table" style={{ minWidth: 960 }}>
                    <thead><tr><th>时间 / 交易对</th><th>方向</th><th>类型</th><th>数量</th><th>止盈触发/委托价</th><th>止损触发/委托价</th><th>触发方式</th><th>状态</th><th>操作</th></tr></thead>
                    <tbody>
                      {filteredAlgos.map((a) => (
                        <tr key={a.algoId}>
                          <td><div className="muted" style={{ fontSize: 11 }}>{timeStr(a.cTime)}</div><strong>{shortInst(a.instId)}</strong></td>
                          <td><span className={`tag ${a.side === 'buy' ? 'tag-buy' : 'tag-sell'}`}>{a.side === 'buy' ? '买/多' : '卖/空'}</span></td>
                          <td>{a.ordType === 'conditional' || a.ordType === 'oco' ? '止盈止损' : a.ordType === 'trigger' ? '计划委托' : a.ordType}</td>
                          <td className="num">{a.sz || (a.closeFraction ? `${Number(a.closeFraction) * 100}%` : '--')}</td>
                          <td className="num">{a.tpTriggerPx ? `${a.tpTriggerPx} / ${a.tpOrdPx === '-1' ? '市价' : a.tpOrdPx || '--'}` : '--'}</td>
                          <td className="num">{a.slTriggerPx ? `${a.slTriggerPx} / ${a.slOrdPx === '-1' ? '市价' : a.slOrdPx || '--'}` : '--'}</td>
                          <td>{a.tpTriggerPxType === 'mark' || a.slTriggerPxType === 'mark' ? '标记价' : a.tpTriggerPxType === 'index' ? '指数价' : '最新价'}</td>
                          <td><span className="tag tag-muted">{a.state === 'live' ? '生效中' : a.state}</span></td>
                          <td><button className="btn btn-xs" onClick={() => cancelAlgo(a)}>撤销</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : bottomTab === 'history' ? (
                historyLoading && historyOrders.length === 0 ? <div className="state-box">正在加载历史委托…</div> : historyError && historyOrders.length === 0 ? (
                  <div className="state-box"><div className="mb8">{historyError}</div><button className="btn btn-sm" onClick={loadHistory}>重试</button></div>
                ) : historyOrders.length === 0 ? <div className="state-box">近 7 天暂无历史委托</div> : (
                  <table className="table">
                    <thead><tr><th>时间</th><th>交易对</th><th>方向/类型</th><th>委托价</th><th>成交均价</th><th>委托量</th><th>成交量</th><th>状态</th></tr></thead>
                    <tbody>
                      {historyOrders.map((o) => (
                        <tr key={o.ordId}>
                          <td className="muted">{timeStr(o.cTime)}</td>
                          <td className="num-strong">{shortInst(o.instId)}</td>
                          <td><span className={`tag ${o.side === 'buy' ? 'tag-buy' : 'tag-sell'}`}>{o.side === 'buy' ? '买' : '卖'}</span> <span className="muted">{o.ordType === 'market' ? '市价' : '限价'}</span></td>
                          <td className="price">{o.px ? fmtPrice(o.px, instruments[o.instId]?.priceDecimals) : '--'}</td>
                          <td className="price">{o.avgPx ? fmtPrice(o.avgPx, instruments[o.instId]?.priceDecimals) : '--'}</td>
                          <td className="num">{fmtQty(o.sz, 8)}</td>
                          <td className="num">{fmtQty(o.accFillSz || '0', 8)}</td>
                          <td><span className="tag tag-muted">{o.state === 'filled' ? '完全成交' : o.state === 'canceled' ? '已撤销' : o.state}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : (
                fillsLoading && fills.length === 0 ? <div className="state-box">加载成交记录中…</div> : fills.length === 0 ? <div className="state-box">暂无近期成交记录</div> : (
                  <table className="table">
                    <thead><tr><th>时间</th><th>交易对</th><th>方向</th><th>成交价</th><th>成交量</th><th>手续费</th></tr></thead>
                    <tbody>
                      {fills.map((f) => (
                        <tr key={f.tradeId}>
                          <td className="muted">{timeStr(f.ts)}</td>
                          <td className="num-strong">{shortInst(f.instId)}</td>
                          <td><span className={`tag ${f.side === 'buy' ? 'tag-buy' : 'tag-sell'}`}>{f.side === 'buy' ? '买入' : '卖出'}</span></td>
                          <td className="price">{fmtPrice(f.fillPx, instruments[f.instId]?.priceDecimals)}</td>
                          <td className="num">{fmtQty(f.fillSz, 8)}</td>
                          <td className="num">{fmtQty(f.fee || '0', 8)} {f.feeCcy || ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </div>
        </div>

        <div className="book-col">
          <OrderBook instId={selectedInstId} tickSz={ins?.tickSz || '0.01'} lastPrice={ticker?.last || 0} open24h={ticker?.open24h || 0} onPickPrice={(px) => setPickedPrice({ px, nonce: Date.now() })} />
        </div>
        <div className="ticket-col">
          <OrderTicket instId={selectedInstId} pickedPrice={pickedPrice} />
        </div>
      </div>

      <AmendOrderModal order={amendOrder} onClose={() => setAmendOrder(null)} />
      <TpSlModal target={tpSlTarget} onClose={() => setTpSlTarget(null)} />
      <CloseModal pos={closePos} onClose={() => setClosePos(null)} />

      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="选择交易对" large>
        <div className="input-wrap mb12">
          <input className="input" placeholder="输入币种或交易对搜索，如 BTC、ETH-USDT、SOL-SWAP" value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} autoFocus />
          {pickerSearch && <button className="btn btn-ghost btn-sm" onClick={() => setPickerSearch('')}><X size={14} /></button>}
        </div>
        <div style={{ maxHeight: 420, overflowY: 'auto' }} className="table-wrap">
          <table className="table">
            <thead><tr><th>交易对</th><th>类型</th><th>最新价</th><th>24H涨跌</th></tr></thead>
            <tbody>
              {pickerList.map((p) => {
                const t = tickers[p.instId];
                const c = changePct(t?.last || 0, t?.open24h || 0);
                return (
                  <tr key={p.instId} style={{ cursor: 'pointer' }} onClick={() => { setSelectedInstId(p.instId); setPickerOpen(false); }}>
                    <td className="num-strong">{shortInst(p.instId)}</td>
                    <td><span className="tag tag-muted">{p.instType === 'SWAP' ? '永续' : '现货'}</span></td>
                    <td className="price">{fmtPrice(t?.last, p.priceDecimals)}</td>
                    <td className="price">{fmtPct(c)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}

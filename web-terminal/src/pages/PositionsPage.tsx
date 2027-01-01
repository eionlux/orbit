import React, { useMemo, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { TpSlModal, TpSlTarget } from '../components/TpSlModal';
import { CloseModal } from '../components/CloseModal';
import { Modal } from '../components/Modal';
import { executeReverse, TpSlSummaryBox } from '../components/OrderActions';
import { estimateReturnPct } from '../lib/tradeMath';
import { fmtMoney, fmtPct, fmtPrice, fmtQty, fmtSignedMoney, shortInst } from '../lib/format';
import { privPost } from '../lib/okxClient';
import { Position } from '../types';

export function PositionsPage() {
  const app = useApp();
  const { positions, instruments, tickers, activeCred, accountLoading, refreshAccount, navigate, notify, confirmAction } = useApp();
  const [filter, setFilter] = useState<'all' | 'SWAP' | 'SPOT'>('all');
  const [pnlFilter, setPnlFilter] = useState<'all' | 'profit' | 'loss'>('all');
  const [sortKey, setSortKey] = useState<'default' | 'upl' | 'notional' | 'lever'>('default');
  const [search, setSearch] = useState('');
  const [tpSlTarget, setTpSlTarget] = useState<TpSlTarget | null>(null);
  const [closePos, setClosePos] = useState<Position | null>(null);
  const [levPos, setLevPos] = useState<Position | null>(null);
  const [levVal, setLevVal] = useState(10);
  const [busyLev, setBusyLev] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list = positions.filter((p) => {
      if (filter === 'SWAP' && p.instId !== '' && !p.instId.endsWith('-SWAP')) return false;
      if (filter === 'SPOT' && p.instId.endsWith('-SWAP')) return false;
      if (pnlFilter === 'profit' && p.upl < 0.005) return false;
      if (pnlFilter === 'loss' && p.upl > -0.005) return false;
      if (q && !p.instId.toUpperCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortKey === 'upl') return b.upl - a.upl;
      if (sortKey === 'notional') return b.notionalUsd - a.notionalUsd;
      if (sortKey === 'lever') return b.lever - a.lever;
      return 0;
    });
  }, [positions, filter, pnlFilter, sortKey, search]);

  const totalNotional = positions.reduce((s, p) => s + p.notionalUsd, 0);
  const totalUpl = positions.reduce((s, p) => s + p.upl, 0);
  const totalMargin = positions.reduce((s, p) => s + p.margin, 0);
  const totalRoe = totalMargin > 0 ? (totalUpl / totalMargin) * 100 : 0;
  const longNotional = positions.reduce((s, p) => s + ((p.posSide === 'long' || (p.posSide === 'net' && p.pos > 0)) ? p.notionalUsd : 0), 0);
  const shortNotional = Math.max(0, totalNotional - longNotional);
  const longPct = totalNotional > 0 ? (longNotional / totalNotional) * 100 : 50;

  const applyLev = async () => {
    if (!levPos || !activeCred) return;
    const lv = Math.max(1, Math.min(125, Math.round(levVal)));
    const ok = await confirmAction({
      title: `调整杠杆至 ${lv}x`,
      lines: [['交易对', levPos.instId], ['当前杠杆', `${levPos.lever}x`], ['新模式/保证金', `${levPos.mgnMode === 'cross' ? '全仓' : '逐仓'} / ${lv}x`], '调整杠杆会改变强平价格与保证金占用，请谨慎操作。'],
      confirmText: '确认调整杠杆',
    });
    if (!ok) return;
    setBusyLev(true);
    try {
      const body: Record<string, unknown> = { instId: levPos.instId, lever: String(lv), mgnMode: levPos.mgnMode || 'cross' };
      if (levPos.posSide === 'long' || levPos.posSide === 'short') body.posSide = levPos.posSide;
      await privPost(activeCred, '/api/v5/account/set-leverage', body);
      notify('success', '杠杆已更新');
      refreshAccount(true);
      setLevPos(null);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '杠杆调整失败');
    } finally {
      setBusyLev(false);
    }
  };

  return (
    <div className="page-wrap">
      <div className="between wrap mb16">
        <div>
          <h1 className="page-title">持仓管理</h1>
          <div className="muted">实时同步 OKX 仓位，明确展示保证金收益率口径与止盈止损具体数字</div>
        </div>
        <div className="flex gap8">
          <button className="btn" onClick={() => refreshAccount(true)}><RefreshCw size={14} className={accountLoading ? 'spin' : ''} /> 刷新仓位</button>
          <button className="btn btn-primary" onClick={() => navigate('trade')}>去交易终端</button>
        </div>
      </div>

      {!activeCred ? (
        <div className="panel state-box">
          <div className="mb12">绑定 API 账户后即可自动查看持仓</div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('settings')}>添加 / 管理 API</button>
        </div>
      ) : (
        <>
          <div className="kpi-grid mb16">
            <div className="kpi-card"><div className="kpi-label">持仓名义价值合计</div><div className="kpi-value price">${fmtMoney(totalNotional)}</div><div className="muted mt4">共 {positions.length} 个仓位方向</div></div>
            <div className="kpi-card">
              <div className="kpi-label">未实现盈亏合计（USD）</div>
              <div className="kpi-value price">{Math.abs(totalUpl) < 0.005 ? '0.00' : fmtSignedMoney(totalUpl)}</div>
              <div className="muted mt4">按保证金口径收益率：<strong className="num-strong">{fmtPct(totalRoe)}</strong></div>
            </div>
            <div className="kpi-card"><div className="kpi-label">已占用保证金</div><div className="kpi-value price">${fmtMoney(totalMargin)}</div><div className="muted mt4">全仓/逐仓保证金之和（估算）</div></div>
            <div className="kpi-card">
              <div className="kpi-label">多空名义分布</div>
              <div className="flex between num-strong" style={{ fontSize: 13 }}><span>多 ${fmtMoney(longNotional, 0)}</span><span>空 ${fmtMoney(shortNotional, 0)}</span></div>
              <div className="ratio-track mt8" style={{ margin: '8px 0 0' }}><div className="ratio-bid" style={{ width: `${longPct}%` }} /><div className="ratio-ask" style={{ width: `${100 - longPct}%` }} /></div>
              <div className="muted mt4" style={{ fontSize: 11 }}>实心=多仓 {totalNotional > 0 ? longPct.toFixed(1) : '0.0'}% · 斜纹=空仓</div>
            </div>
          </div>

          <div className="panel mb16" style={{ padding: '12px 14px' }}>
            <div className="flex between wrap gap12">
              <div className="flex gap8 wrap">
                <div className="seg">
                  <button className={`seg-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>全部</button>
                  <button className={`seg-btn ${filter === 'SWAP' ? 'active' : ''}`} onClick={() => setFilter('SWAP')}>永续合约</button>
                  <button className={`seg-btn ${filter === 'SPOT' ? 'active' : ''}`} onClick={() => setFilter('SPOT')}>现货杠杆</button>
                </div>
                <div className="seg">
                  <button className={`seg-btn ${pnlFilter === 'all' ? 'active' : ''}`} onClick={() => setPnlFilter('all')}>全部盈亏</button>
                  <button className={`seg-btn ${pnlFilter === 'profit' ? 'active' : ''}`} onClick={() => setPnlFilter('profit')}>浮盈</button>
                  <button className={`seg-btn ${pnlFilter === 'loss' ? 'active' : ''}`} onClick={() => setPnlFilter('loss')}>浮亏</button>
                </div>
              </div>
              <div className="flex gap8 wrap">
                <div className="input-wrap" style={{ width: 210 }}>
                  <input className="input" style={{ padding: '5px 8px' }} placeholder="搜索持仓币种" value={search} onChange={(e) => setSearch(e.target.value)} />
                  {search && <button className="btn btn-ghost btn-xs" onClick={() => setSearch('')}><X size={12} /></button>}
                </div>
                <select className="select" style={{ width: 130, padding: '5px 8px' }} value={sortKey} onChange={(e) => setSortKey(e.target.value as any)}>
                  <option value="default">默认排序</option>
                  <option value="upl">按盈亏额</option>
                  <option value="notional">按名义价值</option>
                  <option value="lever">按杠杆倍数</option>
                </select>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="panel state-box">{positions.length === 0 ? '当前账户暂无持仓，可前往交易终端开仓' : '当前筛选条件下没有匹配的持仓'}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {filtered.map((p) => {
                const ins = instruments[p.instId];
                const long = p.posSide === 'long' || (p.posSide === 'net' && p.pos > 0);
                const dec = ins?.priceDecimals ?? 2;
                const refMark = p.markPx || tickers[p.instId]?.last || 0;
                const roe = p.margin > 0 ? (p.upl / p.margin) * 100 : estimateReturnPct({ pnl: p.upl, entryPx: p.avgPx, size: Math.abs(p.pos), ins });
                const flat = Math.abs(p.upl) < 0.005;
                const liqDist = p.liqPx > 0 && refMark > 0 ? (Math.abs(p.liqPx - refMark) / refMark) * 100 : null;
                return (
                  <div className="pos-card" key={`${p.instId}-${p.posSide}`}>
                    <div className="pos-head">
                      <div className="pos-title-wrap">
                        <button className="btn btn-ghost pos-inst-name" style={{ padding: '0 4px' }} onClick={() => navigate('trade', { instId: p.instId })}>{shortInst(p.instId)}</button>
                        <span className="tag tag-muted">{p.instType === 'SPOT' || !p.instId.endsWith('-SWAP') ? '现货杠杆' : '永续'}</span>
                        <span className={long ? 'tag tag-buy' : 'tag tag-sell'}>{long ? '多' : '空'} {p.lever}x</span>
                        <span className="tag tag-muted">{p.mgnMode === 'cross' ? '全仓' : p.mgnMode === 'isolated' ? '逐仓' : '现金'}</span>
                        {p.posSide !== 'net' && <span className="muted" style={{ fontSize: 11 }}>双向持仓（{p.posSide}）</span>}
                      </div>
                      <div className="flex gap6 wrap">
                        <button className="btn btn-sm" onClick={() => setTpSlTarget({ instId: p.instId, pos: p })}>止盈止损</button>
                        <button className="btn btn-sm" onClick={() => setClosePos(p)}>{p.instId.endsWith('-SWAP') ? '平仓（部分/全部）' : '卖出 / 减仓'}</button>
                        {p.instId.endsWith('-SWAP') && (
                          <>
                            <button className="btn btn-sm btn-outline" onClick={() => executeReverse(app, p)}>反向开仓（反手）</button>
                            <button className="btn btn-sm btn-ghost" onClick={() => { setLevPos(p); setLevVal(Math.max(1, Math.round(p.lever || 5))); }}>设杠杆</button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="pos-metrics">
                      <div><div className="pos-metric-label">持仓数量</div><div className="pos-metric-val num">{fmtQty(Math.abs(p.pos), 6)} {p.instId.endsWith('-SWAP') ? '张' : (ins?.base || '')}</div><div className="muted" style={{ fontSize: 11 }}>名义 ${fmtMoney(p.notionalUsd)}</div></div>
                      <div><div className="pos-metric-label">开仓均价</div><div className="pos-metric-val price">{fmtPrice(p.avgPx, dec)}</div></div>
                      <div><div className="pos-metric-label">标记 / 最新价格</div><div className="pos-metric-val price">{fmtPrice(refMark, dec)}</div></div>
                      <div><div className="pos-metric-label">预估强平价 {liqDist !== null ? `（距当前 ${fmtPct(liqDist, 2, false)}）` : ''}</div><div className="pos-metric-val price">{p.liqPx > 0 ? fmtPrice(p.liqPx, dec) : '--'}</div></div>
                      <div>
                        <div className="pos-metric-label">未实现盈亏（USD）· 正负号与收益率一致</div>
                        <div className="pos-metric-val price" style={{ fontWeight: flat ? 500 : 800, color: flat ? 'var(--text-2)' : p.upl >= 0 ? 'var(--up)' : 'var(--down)' }}>{flat ? '0.00' : fmtSignedMoney(p.upl)}</div>
                        <div className="hint" style={{ fontSize: 11.5 }}>保证金收益率：<strong className="num-strong" style={{ color: flat ? 'var(--text-2)' : p.upl >= 0 ? 'var(--up)' : 'var(--down)' }}>{flat ? '0.00%' : fmtPct(roe)}</strong></div>
                      </div>
                      <div><div className="pos-metric-label">占用保证金</div><div className="pos-metric-val price">${fmtMoney(p.margin)}</div></div>
                    </div>

                    <TpSlSummaryBox pos={p} onOpen={() => setTpSlTarget({ instId: p.instId, pos: p })} />
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <TpSlModal target={tpSlTarget} onClose={() => setTpSlTarget(null)} />
      <CloseModal pos={closePos} onClose={() => setClosePos(null)} />
      <Modal open={Boolean(levPos)} onClose={() => setLevPos(null)} title={`设置杠杆 · ${levPos?.instId || ''}`} footer={<><button className="btn" onClick={() => setLevPos(null)}>取消</button><button className="btn btn-primary" disabled={busyLev} onClick={applyLev}>{busyLev ? '提交中…' : '确认设置'}</button></>}>
        <div className="field-label">杠杆倍数（1 - 125）</div>
        <div className="input-wrap mb12"><input className="input num" type="number" value={levVal} onChange={(e) => setLevVal(Number(e.target.value))} /><span className="input-suffix">x</span></div>
        <input type="range" className="mono-slider" min={1} max={125} value={levVal} onChange={(e) => setLevVal(Number(e.target.value))} />
        <div className="pct-btns mt12">{[3, 5, 10, 20, 50, 100].map((v) => <button key={v} className="pct-btn" onClick={() => setLevVal(v)}>{v}x</button>)}</div>
      </Modal>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Search, Star, X, RefreshCw, RotateCcw, ChevronRight } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { changePct, fmtCompact, fmtPct, fmtPrice, shortInst, turnoverInUsdt } from '../lib/format';

type SortMode = 'vol' | 'chgDesc' | 'chgAsc' | 'price' | 'default';

export function MarketsPage() {
  const { instruments, tickers, tickersLoading, tickersError, refreshTickers, watchlist, toggleWatch, navigate, selectedInstId, setSelectedInstId } = useApp();

  // Complete filter state: market type + watchlist-only + quote ccy + sort + search
  const [market, setMarket] = useState<'SPOT' | 'SWAP'>('SPOT');
  const [favOnly, setFavOnly] = useState(false);
  const [quote, setQuote] = useState('ALL');
  const [sort, setSort] = useState<SortMode>('vol');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [showCount, setShowCount] = useState(100);

  // Debounced search with visible "搜索中" state
  useEffect(() => {
    if (searchInput === search) return;
    setSearching(true);
    const t = window.setTimeout(() => {
      setSearch(searchInput);
      setSearching(false);
    }, 180);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  const quoteOptions = useMemo(() => {
    const set = new Set<string>();
    for (const ins of Object.values(instruments)) {
      if (ins.instType === market && ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'EUR', 'USDG', 'DAI'].includes(ins.quote)) set.add(ins.quote);
    }
    const preferred = ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'USDG', 'EUR', 'DAI'];
    return preferred.filter((q) => set.has(q));
  }, [instruments, market]);

  const list = useMemo(() => {
    const q = search.trim().toUpperCase();
    const arr = Object.values(instruments).filter((ins) => {
      if (ins.instType !== market) return false;
      if (favOnly && !watchlist.includes(ins.instId)) return false;
      if (quote !== 'ALL' && ins.quote !== quote) return false;
      if (q && !ins.instId.includes(q) && !ins.base.includes(q)) return false;
      return true;
    });
    arr.sort((a, b) => {
      const ta = tickers[a.instId];
      const tb = tickers[b.instId];
      if (sort === 'chgDesc') return changePct(tb?.last || 0, tb?.open24h || 0) - changePct(ta?.last || 0, ta?.open24h || 0);
      if (sort === 'chgAsc') return changePct(ta?.last || 0, ta?.open24h || 0) - changePct(tb?.last || 0, tb?.open24h || 0);
      if (sort === 'price') return (tb?.last || 0) - (ta?.last || 0);
      if (sort === 'default') return a.instId.localeCompare(b.instId);
      return turnoverInUsdt(b.quote, tb?.volCcy24h || 0, tickers) - turnoverInUsdt(a.quote, ta?.volCcy24h || 0, tickers);
    });
    return arr;
  }, [instruments, tickers, market, favOnly, quote, search, sort, watchlist]);

  const resetFilters = () => {
    setFavOnly(false); setQuote('ALL'); setSort('vol'); setSearchInput(''); setSearch('');
  };

  const activeFilterCount = (favOnly ? 1 : 0) + (quote !== 'ALL' ? 1 : 0) + (sort !== 'vol' ? 1 : 0) + (search ? 1 : 0);
  const shown = list.slice(0, showCount);

  const openTrade = (instId: string) => {
    setSelectedInstId(instId);
    navigate('trade', { instId });
  };

  return (
    <div className="page-wrap">
      <div className="between wrap mb16">
        <div>
          <h1 className="page-title">行情中心</h1>
          <div className="muted">实时行情与完整筛选 · 涨跌颜色采用纯黑白灰阶与箭头符号区分（白实涨 / 灰跌 / 平盘灰）</div>
        </div>
        <div className="flex gap8">
          <div className="seg">
            <button className={`seg-btn ${market === 'SPOT' ? 'active' : ''}`} onClick={() => { setMarket('SPOT'); setQuote('ALL'); }}>现货行情</button>
            <button className={`seg-btn ${market === 'SWAP' ? 'active' : ''}`} onClick={() => { setMarket('SWAP'); setQuote('ALL'); }}>永续合约</button>
          </div>
          <button className="btn" onClick={() => refreshTickers()}><RefreshCw size={14} className={tickersLoading ? 'spin' : ''} /> 刷新行情</button>
        </div>
      </div>

      {tickersError && Object.keys(tickers).length === 0 && (
        <div className="error-banner mb16">
          <span>行情接口请求失败：{tickersError}</span>
          <button className="btn btn-sm" onClick={refreshTickers}>立即重试</button>
        </div>
      )}

      <div className="panel">
        {/* Search + active filter summary */}
        <div style={{ padding: '14px 16px 8px' }}>
          <div className="flex between wrap gap12 mb12">
            <div className="input-wrap" style={{ width: 'min(420px, 100%)' }}>
              <Search size={14} style={{ marginLeft: 10, color: 'var(--text-3)', flexShrink: 0 }} />
              <input
                className="input"
                placeholder="搜索币种 / 交易对（如 BTC、DOGE）"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                style={{ border: 'none' }}
              />
              {searching && <span className="input-suffix txt-3" style={{ fontWeight: 400 }}>搜索中…</span>}
              {searchInput && <button className="btn btn-ghost btn-sm" style={{ borderRadius: 0 }} title="一键清除" onClick={() => { setSearchInput(''); setSearch(''); }}><X size={14} /></button>}
            </div>
            <div className="flex gap8 wrap">
              <button className={`btn btn-sm ${favOnly ? 'btn-primary' : ''}`} onClick={() => setFavOnly(!favOnly)}><Star size={13} fill={favOnly ? 'currentColor' : 'none'} /> 只看自选 {favOnly ? '✓' : ''}</button>
              {activeFilterCount > 0 && (
                <button className="btn btn-sm btn-outline" onClick={resetFilters} title="清除全部筛选条件"><RotateCcw size={12} /> 重置筛选 ({activeFilterCount})</button>
              )}
            </div>
          </div>

          {/* Sort bar - horizontally scrollable */}
          <div className="mb8">
            <div className="muted mb4" style={{ fontSize: 11 }}>排序方式</div>
            <div className="hscroll">
              {([
                ['vol', '成交额排序'], ['chgDesc', '涨幅榜 ↓'], ['chgAsc', '跌幅榜 ↑'], ['price', '最新价从高到低'], ['default', '默认代码序'],
              ] as Array<[SortMode, string]>).map(([k, label]) => (
                <button key={k} className={`btn btn-sm ${sort === k ? 'btn-primary' : ''}`} onClick={() => setSort(k)}>{label}{sort === k ? ' ✓' : ''}</button>
              ))}
            </div>
          </div>

          {/* Quote currency bar - horizontally scrollable with fade & hint */}
          <div className="mb8">
            <div className="between mb4"><span className="muted" style={{ fontSize: 11 }}>计价币种</span><span className="muted flex" style={{ fontSize: 10.5 }}>可横向滑动 <ChevronRight size={11} /></span></div>
            <div className="hscroll">
              <button className={`btn btn-sm ${quote === 'ALL' ? 'btn-primary' : ''}`} onClick={() => setQuote('ALL')}>全部计价</button>
              {quoteOptions.map((q) => <button key={q} className={`btn btn-sm ${quote === q ? 'btn-primary' : ''}`} onClick={() => setQuote(q)}>{q}</button>)}
            </div>
          </div>

          <div className="between hint mb4" style={{ fontSize: 11.5 }}>
            <span>
              当前筛选：<strong>{market === 'SPOT' ? '现货' : '永续'}</strong> · <strong>{favOnly ? '自选' : '全部'}</strong> · 计价 <strong>{quote === 'ALL' ? '全部' : quote}</strong> · 排序 <strong>{{ vol: '成交额', chgDesc: '涨幅', chgAsc: '跌幅', price: '最新价', default: '默认' }[sort]}</strong> {search ? `· 关键词「${search}」` : ''}
            </span>
            <span>共匹配 <strong className="num-strong">{list.length}</strong> 个交易对</span>
          </div>
        </div>

        <div className="table-wrap">
          <table className="table" style={{ minWidth: 920 }}>
            <thead>
              <tr>
                <th>交易对</th>
                <th>最新价</th>
                <th>24H最高</th>
                <th>24H最低</th>
                <th>24H成交额(USDT)</th>
                <th>24H涨跌幅</th>
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {tickersLoading && list.length === 0 ? (
                <tr><td colSpan={7}><div className="state-box">正在加载行情列表…</div></td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={7}>
                  <div className="state-box">
                    <div className="mb8">{favOnly ? '自选列表为空，点击左侧 ★ 添加自选' : search ? `未找到与「${search}」匹配的交易对` : '当前筛选条件下无交易对'}</div>
                    {(favOnly || search || activeFilterCount > 0) && <button className="btn btn-sm" onClick={resetFilters}>清除筛选并查看全部</button>}
                  </div>
                </td></tr>
              ) : shown.map((ins) => {
                const t = tickers[ins.instId];
                const last = t?.last || 0;
                const pct = changePct(last, t?.open24h || 0);
                const flat = Math.abs(pct) < 0.005;
                const isFav = watchlist.includes(ins.instId);
                return (
                  <tr key={ins.instId} style={{ cursor: 'pointer' }} onClick={() => openTrade(ins.instId)}>
                    <td>
                      <div className="flex gap6">
                        <Star size={14} fill={isFav ? 'currentColor' : 'none'} className={isFav ? 'txt-1' : 'txt-3'} style={{ flexShrink: 0 }} onClick={(e) => { e.stopPropagation(); toggleWatch(ins.instId); }} />
                        <strong>{ins.base}<span className="txt-3" style={{ fontWeight: 400 }}>/{ins.quote}</span></strong>
                        {ins.instType === 'SWAP' && <span className="tag tag-muted">永续</span>}
                      </div>
                    </td>
                    <td className="price num-strong" style={{ fontSize: 13 }}>{fmtPrice(last, ins.priceDecimals)}</td>
                    <td className="price txt-2">{fmtPrice(t?.high24h, ins.priceDecimals)}</td>
                    <td className="price txt-2">{fmtPrice(t?.low24h, ins.priceDecimals)}</td>
                    <td className="price">{ins.quote === 'USDT' ? fmtCompact(t?.volCcy24h) : '≈' + fmtCompact(turnoverInUsdt(ins.quote, t?.volCcy24h || 0, tickers))}</td>
                    <td>
                      <span className="price" style={{ fontWeight: flat ? 400 : 700, color: flat ? 'var(--text-3)' : 'var(--text-1)' }} title={flat ? '平盘（涨跌幅接近 0，统一灰色）' : pct > 0 ? '24H上涨' : '24H下跌'}>
                        {flat ? '0.00%' : `${pct > 0 ? '▲ +' : '▼ -'}${Math.abs(pct).toFixed(2)}%`}
                      </span>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="flex gap4" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn btn-xs btn-primary" onClick={() => openTrade(ins.instId)}>去交易</button>
                        {ins.instType === 'SWAP' && <button className="btn btn-xs" onClick={() => openTrade(`${ins.base}-USDT` in instruments ? `${ins.base}-USDT` : ins.instId)}>现货</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {shown.length < list.length && (
          <div style={{ textAlign: 'center', padding: 14, borderTop: '1px solid var(--line)' }}>
            <button className="btn btn-sm" onClick={() => setShowCount((c) => c + 100)}>加载更多（剩余 {list.length - shown.length} 个交易对）</button>
          </div>
        )}
      </div>
    </div>
  );
}

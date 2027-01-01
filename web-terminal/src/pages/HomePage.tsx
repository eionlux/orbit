import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, ArrowUpRight, QrCode, Coins, BarChart3, Eye, EyeOff, ExternalLink, Lock, Unlock } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { buildTpSlSummary } from '../lib/positionSummary';
import { changePct, fmtCompact, fmtMoney, fmtPct, fmtPrice, fmtQty, fmtSignedMoney, shortInst } from '../lib/format';
import { privGet } from '../lib/okxClient';

export function HomePage() {
  const app = useApp();
  const { account, positions, pendingOrders, instruments, tickers, watchlist, activeCred, navigate, setSelectedInstId, markPrices, legacyLockedCount } = app;
  const [hideAsset, setHideAsset] = useState(false);
  const [fundingTotalUsd, setFundingTotalUsd] = useState<number | null>(null);
  const [moverTab, setMoverTab] = useState<'vol' | 'gain' | 'loss'>('vol');

  useEffect(() => {
    if (!activeCred) { setFundingTotalUsd(null); return; }
    privGet<any>(activeCred, '/api/v5/asset/balances').then((rows) => {
      // approximate USDT value by summing stablecoin balances + note
      const usdStable = rows.reduce((s, r) => s + (['USDT', 'USDC', 'USDG', 'DAI'].includes(r.ccy) ? Number(r.bal || 0) : 0), 0);
      setFundingTotalUsd(usdStable);
    }).catch(() => setFundingTotalUsd(null));
  }, [activeCred?.apiKey]);

  const totalUpl = positions.reduce((s, p) => s + p.upl, 0);
  const totalMargin = positions.reduce((s, p) => s + p.margin, 0);
  const totalRoe = totalMargin > 0 ? (totalUpl / totalMargin) * 100 : 0;
  const mask = (s: string) => hideAsset ? '******' : s;

  const topMovers = (() => {
    const arr = Object.values(instruments).filter((i) => i.instType === 'SWAP' && i.quote === 'USDT');
    arr.sort((a, b) => {
      const ta = tickers[a.instId], tb = tickers[b.instId];
      if (moverTab === 'gain') return changePct(tb?.last || 0, tb?.open24h || 0) - changePct(ta?.last || 0, ta?.open24h || 0);
      if (moverTab === 'loss') return changePct(ta?.last || 0, ta?.open24h || 0) - changePct(tb?.last || 0, tb?.open24h || 0);
      return (tb?.volCcy24h || 0) - (ta?.volCcy24h || 0);
    });
    return arr.slice(0, 6);
  })();

  return (
    <div className="page-wrap">
      <div className="between wrap mb16">
        <div>
          <h1 className="page-title">Orbit 资产与市场总览</h1>
          <div className="muted">专业交易终端网页版 · 全部功能覆盖 PC 端</div>
        </div>
        <div className="flex gap8">
          <button className="btn btn-primary" onClick={() => navigate('trade')}><BarChart3 size={14} /> 进入专业交易终端</button>
          <button className="btn" onClick={() => navigate('markets')}>浏览行情</button>
        </div>
      </div>

      {!activeCred && (
        <div className="error-banner mb16" style={{ justifyContent: 'space-between' }}>
          <div><strong>{legacyLockedCount > 0 ? '旧 API 账户待迁移' : '尚未启用 API 账户'}</strong><div className="hint">行情与 K 线可直接使用；{legacyLockedCount > 0 ? '在设置页输入一次旧主密码迁移后即可永久免密使用' : '添加 API 账户后自动生效，即可查看资产、下单、划转、提币与止盈止损'}。</div></div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('settings')}>{legacyLockedCount > 0 ? '去迁移账户' : '绑定 API 账户'}</button>
        </div>
      )}

      <div className="kpi-grid mb16">
        <div className="kpi-card">
          <div className="kpi-label">交易账户总权益 (USD) <button className="btn btn-ghost btn-xs" onClick={() => setHideAsset(!hideAsset)}>{hideAsset ? <EyeOff size={13} /> : <Eye size={13} />}</button></div>
          <div className="kpi-value price">{account ? mask(`$${fmtMoney(account.totalEq)}`) : '--'}</div>
          <div className="muted mt4">可用权益：<span className="num-strong">{account ? mask(`$${fmtMoney(account.availEq)}`) : '--'}</span></div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">资金账户（USDT/稳定币估值）</div>
          <div className="kpi-value price">{fundingTotalUsd !== null ? mask(`$${fmtMoney(fundingTotalUsd)}`) : '--'}</div>
          <div className="muted mt4">完整多币种估值请见「资产」页</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">持仓未实现盈亏</div>
          <div className="kpi-value price">{positions.length ? mask(fmtSignedMoney(totalUpl)) : '$0.00'}</div>
          <div className="muted mt4">保证金收益率：<strong className="num-strong">{positions.length ? fmtPct(totalRoe) : '0.00%'}</strong> · {positions.length} 个仓位</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">当前挂单</div>
          <div className="kpi-value price">{pendingOrders.length} <span style={{ fontSize: 14, fontWeight: 400 }}>笔</span></div>
          <div className="muted mt4"><button className="btn btn-ghost btn-xs" style={{ padding: 0 }} onClick={() => navigate('trade')}>在交易终端管理 →</button></div>
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex gap8 wrap mb16">
        {[
          { label: '资金划转', icon: <ArrowLeftRight size={14} />, go: () => navigate('assets', { tab: 'transfer' }) },
          { label: '提币 / 转币', icon: <ArrowUpRight size={14} />, go: () => navigate('assets', { tab: 'withdraw' }) },
          { label: '收款二维码', icon: <QrCode size={14} />, go: () => navigate('assets', { tab: 'deposit' }) },
          { label: '借贷 / 还币', icon: <Coins size={14} />, go: () => navigate('assets', { tab: 'borrow' }) },
          { label: '持仓与止盈止损', icon: <Coins size={14} />, go: () => navigate('positions') },
          { label: 'Legend 清算热力图', icon: <ExternalLink size={14} />, go: () => navigate('legend') },
        ].map((q) => <button key={q.label} className="btn" onClick={q.go}>{q.icon}{q.label}</button>)}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        <div className="panel">
          <div className="between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
            <strong>自选行情</strong>
            <button className="btn btn-xs btn-ghost" onClick={() => navigate('markets')}>全部行情 →</button>
          </div>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 420 }}>
              <thead><tr><th>交易对</th><th>最新价</th><th>24H涨跌</th></tr></thead>
              <tbody>
                {watchlist.slice(0, 8).map((id) => {
                  const ins = instruments[id];
                  const t = tickers[id];
                  const c = changePct(t?.last || 0, t?.open24h || 0);
                  return (
                    <tr key={id} style={{ cursor: 'pointer' }} onClick={() => { setSelectedInstId(id); navigate('trade', { instId: id }); }}>
                      <td><strong>{shortInst(id)}</strong> {id.endsWith('-SWAP') && <span className="tag tag-muted">永续</span>}</td>
                      <td className="price">{fmtPrice(t?.last, ins?.priceDecimals ?? 2)}</td>
                      <td className={`price ${Math.abs(c) < 0.005 ? 'txt-3' : c > 0 ? 'up-txt' : 'down-txt'}`}>{fmtPct(c)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ borderTop: '1px solid var(--line)', padding: '10px 16px' }}>
            <div className="flex gap8 mb8">
              <strong style={{ fontSize: 12 }}>合约热榜</strong>
              <div className="seg" style={{ padding: 1 }}>
                <button className={`seg-btn ${moverTab === 'vol' ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setMoverTab('vol')}>成交额</button>
                <button className={`seg-btn ${moverTab === 'gain' ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setMoverTab('gain')}>涨幅</button>
                <button className={`seg-btn ${moverTab === 'loss' ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setMoverTab('loss')}>跌幅</button>
              </div>
            </div>
            <div className="flex gap12 wrap">
              {topMovers.map((m) => {
                const t = tickers[m.instId];
                const c = changePct(t?.last || 0, t?.open24h || 0);
                return (
                  <div key={m.instId} style={{ cursor: 'pointer' }} onClick={() => navigate('trade', { instId: m.instId })}>
                    <div style={{ fontWeight: 700 }}>{m.base}</div>
                    <div className="price" style={{ fontSize: 12 }}>{fmtPrice(t?.last, m.priceDecimals)}</div>
                    <div className={`price ${moverTab === 'vol' || Math.abs(c) < 0.005 ? 'muted' : c > 0 ? 'up-txt' : 'down-txt'}`} style={{ fontSize: 11 }}>{moverTab === 'vol' ? `额 ${fmtCompact(t?.volCcy24h)}` : fmtPct(c)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel">
            <div className="between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
              <strong>当前持仓摘要</strong>
              <button className="btn btn-xs btn-ghost" onClick={() => navigate('positions')}>管理持仓与止盈止损 →</button>
            </div>
            {positions.length === 0 ? <div className="state-box">暂无持仓</div> : (
              <div style={{ padding: '6px 0' }}>
                {positions.slice(0, 4).map((p) => {
                  const ins = instruments[p.instId];
                  const info = buildTpSlSummary(p, app.pendingAlgos, ins);
                  const long = p.posSide === 'long' || (p.posSide === 'net' && p.pos > 0);
                  const flat = Math.abs(p.upl) < 0.005;
                  return (
                    <div key={`${p.instId}-${p.posSide}`} style={{ padding: '9px 16px', borderBottom: '1px solid var(--line)' }}>
                      <div className="between wrap">
                        <div className="flex gap6 wrap">
                          <strong>{shortInst(p.instId)}</strong>
                          <span className={long ? 'tag tag-solid' : 'tag tag-outline'}>{long ? '多' : '空'} {fmtQty(p.lever, 0)}x</span>
                        </div>
                        <span className="num-strong">{flat ? '0.00' : fmtSignedMoney(p.upl)} USD</span>
                      </div>
                      <div className="muted mt4" style={{ fontSize: 11 }}>
                        {info ? `止盈 ${info.tpPrices.join('/') || '--'}（预估 ${fmtSignedMoney(info.tpPnl ?? 0)}）· 止损 ${info.slPrices.join('/') || '--'}（预估 ${fmtSignedMoney(info.slPnl ?? 0)}）` : '未设置止盈止损（前往持仓页一键设置）'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="panel card-pad">
            <div className="flex between mb8"><strong>CoinGlass Legend 专业图表</strong><ExternalLink size={14} className="txt-2" /></div>
            <div className="hint mb12">内置 CoinGlass Legend 清算热力图、订单流与专业绘图工具，随时一键跳转。</div>
            <div className="flex gap8"><button className="btn btn-sm" onClick={() => navigate('legend')}>内嵌打开 Legend</button><a className="btn btn-sm btn-ghost" href="https://www.coinglass.com/zh/legend" target="_blank" rel="noreferrer">新窗口打开 ↗</a></div>
          </div>
        </div>
      </div>
    </div>
  );
}

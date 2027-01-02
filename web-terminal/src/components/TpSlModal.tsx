import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useApp } from '../state/AppContext';
import { privPost } from '../lib/okxClient';
import { estimateClosePnl, estimateReturnPct } from '../lib/tradeMath';
import { posDir, posIsLong } from '../lib/positionSummary';
import { floorToStep, fmtMoney, fmtPrice, fmtQty, fmtSignedMoney, fmtPct } from '../lib/format';
import { Position } from '../types';

export interface TpSlTarget {
  instId: string;
  pos?: Position;
  defaultSide?: 'buy' | 'sell';
  defaultSz?: number;
  defaultTdMode?: string;
  defaultTpPrice?: number;
  defaultSlPrice?: number;
}

export function TpSlModal({ target, onClose }: { target: TpSlTarget | null; onClose: () => void }) {
  const { instruments, tickers, markPrices, pendingAlgos, activeCred, config, notify, confirmAction, refreshAlgos, refreshAccount } = useApp();
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [tpOrdPx, setTpOrdPx] = useState('');
  const [slOrdPx, setSlOrdPx] = useState('');
  const [triggerType, setTriggerType] = useState('last');
  const [szStr, setSzStr] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const pos = target.pos;
    const maxSz = pos ? Math.abs(pos.pos) : (target.defaultSz ?? 0);
    setSzStr(maxSz > 0 ? String(maxSz) : '');
    setTpPrice(target.defaultTpPrice && target.defaultTpPrice > 0 ? String(target.defaultTpPrice) : '');
    setSlPrice(target.defaultSlPrice && target.defaultSlPrice > 0 ? String(target.defaultSlPrice) : '');
    setTpOrdPx(''); setSlOrdPx('');
    setTriggerType('last');
  }, [target]);

  if (!target) return null;
  const ins = instruments[target.instId];
  const ticker = tickers[target.instId];
  const pos = target.pos;
  const markPrice = pos?.markPx || markPrices[target.instId] || ticker?.last || 0;
  const sizeAbs = pos ? Math.abs(pos.pos) : (target.defaultSz ?? 0);
  const isSpot = target.instId.endsWith('-SWAP') ? false : (pos ? pos.instType === 'SPOT' : true);
  const tdMode = pos ? pos.mgnMode : (target.defaultTdMode || (isSpot ? 'cash' : 'cross'));
  const closeSide: 'buy' | 'sell' = pos ? (posIsLong(pos) ? 'sell' : 'buy') : (target.defaultSide || 'sell');
  const dir = pos ? posDir(pos) : (closeSide === 'buy' ? -1 : 1); // TP/SL direction = position direction for PnL
  const pnlDir = pos ? posDir(pos) : (target.defaultSide === 'buy' ? 1 : -1);

  const szNum = Number(szStr) || 0;
  const ratio = sizeAbs > 0 && szNum > 0 ? szNum / sizeAbs : 1;
  const marginSlice = pos && pos.margin > 0 ? pos.margin * ratio : undefined;

  const mine = pendingAlgos.filter((a) => a.instId === target.instId && (a.tpTriggerPx || a.slTriggerPx));

  const submit = async () => {
    if (!activeCred) return notify('info', '请先绑定 API 账户（右上角设置）');
    const tp = Number(tpPrice) || 0;
    const sl = Number(slPrice) || 0;
    if (tp <= 0 && sl <= 0) return notify('error', '请至少填写止盈触发价或止损触发价之一');
    if (szNum <= 0) return notify('error', '请输入策略数量');
    if (ins && !isSpot) {
      const minSz = Number(ins.minSz) || 0.01;
      if (szNum < minSz) return notify('error', `策略数量小于最小下单量 ${ins.minSz} 张`);
    }

    const tpPnl = tp > 0 ? estimateClosePnl({ price: tp, entryPx: pos?.avgPx || markPrice, size: szNum, dir: pnlDir, ins }) : null;
    const slPnl = sl > 0 ? estimateClosePnl({ price: sl, entryPx: pos?.avgPx || markPrice, size: szNum, dir: pnlDir, ins }) : null;

    const warnDir = pos ? (
      (tp > 0 && ((pnlDir === 1 && tp <= pos.avgPx) || (pnlDir === -1 && tp >= pos.avgPx))) ||
      (sl > 0 && ((pnlDir === 1 && sl >= pos.avgPx) || (pnlDir === -1 && sl <= pos.avgPx)))
    ) : false;

    const ok = await confirmAction({
      title: `确认设置止盈止损 · ${target.instId.replace('-SWAP', '')}`,
      lines: [
        ['方向', `${closeSide === 'sell' ? '卖出/平多' : '买入/平空'}（${tdMode === 'cash' ? '现货' : tdMode === 'cross' ? '全仓' : '逐仓'}）`],
        ['策略数量', `${szStr} ${isSpot ? (ins?.base || '') : '张'}`],
        ['止盈触发价', tp > 0 ? `${tp}（委托价 ${tpOrdPx || '市价'}）` : '--'],
        ['止损触发价', sl > 0 ? `${sl}（委托价 ${slOrdPx || '市价'}）` : '--'],
        ['触发方式', triggerType === 'mark' ? '标记价' : triggerType === 'index' ? '指数价' : '最新价'],
        ['止盈预估盈亏', tpPnl !== null ? `${fmtSignedMoney(tpPnl)} USD` : '--'],
        ['止损预估盈亏', slPnl !== null ? `${fmtSignedMoney(slPnl)} USD` : '--'],
      ],
      confirmText: '确认挂出策略',
      riskCheckbox: warnDir ? '部分触发价与持仓均价盈亏方向相反（可能为止盈保本变亏损或止损锁定盈利），我已确认' : undefined,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        instId: target.instId,
        tdMode,
        side: closeSide,
        ordType: 'conditional',
        sz: String(szNum),
        reduceOnly: Boolean(pos && !isSpot),
        ...(pos && pos.posSide !== 'net' ? { posSide: pos.posSide } : {}),
        ...(tp > 0 ? { tpTriggerPx: String(tp), tpOrdPx: Number(tpOrdPx) > 0 ? String(Number(tpOrdPx)) : '-1', tpTriggerPxType: triggerType } : {}),
        ...(sl > 0 ? { slTriggerPx: String(sl), slOrdPx: Number(slOrdPx) > 0 ? String(Number(slOrdPx)) : '-1', slTriggerPxType: triggerType } : {}),
      };
      await privPost(activeCred, '/api/v5/trade/order-algo', body);
      notify('success', '止盈止损策略已提交');
      setTpPrice(''); setSlPrice(''); setTpOrdPx(''); setSlOrdPx('');
      await refreshAlgos();
      refreshAccount(true);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '设置止盈止损失败');
    } finally {
      setBusy(false);
    }
  };

  const cancelAlgo = async (algoId: string) => {
    if (!activeCred) return;
    const ok = await confirmAction({ title: '撤销止盈止损策略', lines: [`确定撤销策略单 ${algoId} 吗？`], confirmText: '撤销策略' });
    if (!ok) return;
    setCancelBusyId(algoId);
    try {
      await privPost(activeCred, '/api/v5/trade/cancel-algos', [{ instId: target.instId, algoId }]);
      notify('success', '策略单已撤销');
      await refreshAlgos();
      refreshAccount(true);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '撤销失败');
    } finally {
      setCancelBusyId(null);
    }
  };

  return (
    <Modal
      open={true}
      onClose={onClose}
      large
      title={`止盈止损 · ${target.instId.replace('-SWAP', '')}${isSpot ? '（现货）' : '（永续）'}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>关闭</button>
          <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '确认挂出止盈止损'}</button>
        </>
      }
    >
      {pos && (
        <div className="panel card-pad mb12" style={{ padding: 12, background: 'var(--bg-panel-2)' }}>
          <div className="between wrap gap8">
            <div>持仓：{pos.posSide === 'net' ? (pos.pos > 0 ? '多' : '空') : pos.posSide === 'long' ? '多仓' : '空仓'} {fmtQty(sizeAbs, 6)} {isSpot ? ins?.base : '张'} · {pos.lever}x</div>
            <div className="num">开仓均价 <strong>{fmtPrice(pos.avgPx, ins?.priceDecimals)}</strong> · 最新/标记 <strong>{fmtPrice(markPrice, ins?.priceDecimals)}</strong></div>
          </div>
        </div>
      )}

      {mine.length > 0 && (
        <div className="mb16">
          <div className="between mb8">
            <strong>当前生效的止盈止损（{mine.length}）</strong>
          </div>
          <div className="table-wrap" style={{ border: '1px solid var(--line)', borderRadius: 5 }}>
            <table className="table" style={{ minWidth: 640 }}>
              <thead><tr><th>类型/状态</th><th>数量</th><th>止盈价</th><th>止损价</th><th>触发方式</th><th>操作</th></tr></thead>
              <tbody>
                {mine.map((a) => {
                  const tpN = Number(a.tpTriggerPx) || 0;
                  const slN = Number(a.slTriggerPx) || 0;
                  const entry = pos?.avgPx || markPrice;
                  const q = Number(a.sz) > 0 ? Number(a.sz) : sizeAbs;
                  const tpP = tpN > 0 ? estimateClosePnl({ price: tpN, entryPx: entry, size: q, dir: pnlDir, ins }) : null;
                  const slP = slN > 0 ? estimateClosePnl({ price: slN, entryPx: entry, size: q, dir: pnlDir, ins }) : null;
                  return (
                    <tr key={a.algoId}>
                      <td>
                        <div>止盈止损</div>
                        <span className="tag tag-muted">{a.state === 'live' ? '生效中' : a.state}</span>
                      </td>
                      <td className="num">{a.sz || (a.closeFraction ? `${Number(a.closeFraction) * 100}%` : '--')}</td>
                      <td>
                        {tpN > 0 ? <><div className="num-strong">{fmtPrice(tpN, ins?.priceDecimals)}</div><div className="muted" style={{ fontSize: 11 }}>{tpP !== null ? fmtSignedMoney(tpP) : ''}</div></> : '--'}
                      </td>
                      <td>
                        {slN > 0 ? <><div className="num-strong">{fmtPrice(slN, ins?.priceDecimals)}</div><div className="muted" style={{ fontSize: 11 }}>{slP !== null ? fmtSignedMoney(slP) : ''}</div></> : '--'}
                      </td>
                      <td>{triggerTypeLabel(a.tpTriggerPxType || a.slTriggerPxType || a.triggerPxType)}</td>
                      <td><button className="btn btn-xs" disabled={cancelBusyId === a.algoId} onClick={() => cancelAlgo(a.algoId)}>撤销</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="between mb12">
        <span className="field-label" style={{ margin: 0 }}>策略数量（{isSpot ? (ins?.base || '币') : '张'}）</span>
        <div className="flex gap4">
          {[0.25, 0.5, 1].map((r) => (
            <button key={r} className="btn btn-xs" onClick={() => setSzStr(String(floorToStep(sizeAbs * r, ins?.lotSz || '0.001')))}>{r * 100}%</button>
          ))}
          {sizeAbs > 0 && <span className="muted" style={{ marginLeft: 6 }}>上限 {fmtQty(sizeAbs, 8)}</span>}
        </div>
      </div>
      <div className="input-wrap mb12"><input className="input num" type="number" step="any" value={szStr} onChange={(e) => setSzStr(e.target.value)} placeholder="输入策略平仓数量" /></div>

      <div className="flex gap12 mb12">
        <div className="grow">
          <span className="field-label">触发方式</span>
          <select className="select" value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
            <option value="last">最新价触发</option>
            <option value="mark">标记价触发（防插针）</option>
            <option value="index">指数价触发</option>
          </select>
        </div>
      </div>

      <div className="panel mb12" style={{ padding: 12, borderColor: 'var(--line-strong)' }}>
        <div className="between mb8"><strong>止盈（Take Profit）</strong><span className="tag tag-solid">TP</span></div>
        <div className="flex gap8 mb8">
          <div className="input-wrap grow"><input className="input num" type="number" step="any" placeholder={`止盈触发价（参考 ${fmtPrice(markPrice, ins?.priceDecimals)}）`} value={tpPrice} onChange={(e) => setTpPrice(e.target.value)} /></div>
          <div className="input-wrap grow"><input className="input num" type="number" step="any" placeholder="委托价（留空=市价）" value={tpOrdPx} onChange={(e) => setTpOrdPx(e.target.value)} /></div>
        </div>
        <div className="hint">
          预计盈亏：{Number(tpPrice) > 0 ? <strong className="num-strong">{fmtSignedMoney(estimateClosePnl({ price: Number(tpPrice), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, dir: pnlDir, ins }))} USD</strong> : '--'}
          {Number(tpPrice) > 0 && marginSlice ? `（保证金收益率 ${fmtPct(estimateReturnPct({ pnl: estimateClosePnl({ price: Number(tpPrice), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, dir: pnlDir, ins }), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, ins, marginSlice }))}）` : ''}
        </div>
      </div>

      <div className="panel" style={{ padding: 12, borderColor: 'var(--line-strong)' }}>
        <div className="between mb8"><strong>止损（Stop Loss）</strong><span className="tag tag-outline">SL</span></div>
        <div className="flex gap8 mb8">
          <div className="input-wrap grow"><input className="input num" type="number" step="any" placeholder={`止损触发价（参考 ${fmtPrice(markPrice, ins?.priceDecimals)}）`} value={slPrice} onChange={(e) => setSlPrice(e.target.value)} /></div>
          <div className="input-wrap grow"><input className="input num" type="number" step="any" placeholder="委托价（留空=市价）" value={slOrdPx} onChange={(e) => setSlOrdPx(e.target.value)} /></div>
        </div>
        <div className="hint">
          预计盈亏：{Number(slPrice) > 0 ? <strong className="num-strong">{fmtSignedMoney(estimateClosePnl({ price: Number(slPrice), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, dir: pnlDir, ins }))} USD</strong> : '--'}
          {Number(slPrice) > 0 && marginSlice ? `（保证金收益率 ${fmtPct(estimateReturnPct({ pnl: estimateClosePnl({ price: Number(slPrice), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, dir: pnlDir, ins }), entryPx: pos?.avgPx || markPrice, size: szNum || sizeAbs || 1, ins, marginSlice }))}）` : ''}
        </div>
      </div>
      <div className="muted mt12">说明：收益率优先按「占用保证金收益率（ROE）」计算；未设置杠杆保证金信息时按名义价值收益率计算。策略提交后状态可在下方或底部「策略委托」查看。</div>
    </Modal>
  );
}

function triggerTypeLabel(v?: string) {
  if (v === 'mark') return '标记价';
  if (v === 'index') return '指数价';
  return '最新价';
}

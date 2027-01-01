import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useApp } from '../state/AppContext';
import { privPost } from '../lib/okxClient';
import { buildTpSlSummary, posIsLong } from '../lib/positionSummary';
import { fmtMoney, fmtPct, fmtPrice, fmtQty, fmtSignedMoney } from '../lib/format';
import { OrderRec, Position } from '../types';

export function AmendOrderModal({ order, onClose }: { order: OrderRec | null; onClose: () => void }) {
  const { instruments, activeCred, notify, confirmAction, refreshAccount, loadHistory } = useApp();
  const [px, setPx] = useState('');
  const [sz, setSz] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (order) { setPx(order.px || ''); setSz(order.sz || ''); }
  }, [order]);
  if (!order) return null;
  const ins = instruments[order.instId];

  const submit = async () => {
    if (!activeCred) return notify('info', '请先绑定 API 账户（右上角设置）');
    const nPx = Number(px) || 0;
    const nSz = Number(sz) || 0;
    if (nPx <= 0 && nSz <= 0) return notify('error', '请填写新的价格或数量');
    const ok = await confirmAction({
      title: '确认改单',
      lines: [
        ['交易对 / 订单号', order.instId],
        ['原价格 / 数量', `${order.px || '市价'} / ${order.sz}`],
        ['新价格', nPx > 0 ? String(nPx) : '不变'],
        ['新数量', nSz > 0 ? String(nSz) : '不变'],
      ],
      confirmText: '确认修改委托',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = { instId: order.instId, ordId: order.ordId };
      if (nPx > 0) body.newPx = nPx.toFixed(ins?.priceDecimals ?? 4);
      if (nSz > 0) body.newSz = String(nSz);
      await privPost(activeCred, '/api/v5/trade/amend-order', body);
      notify('success', '改单成功');
      refreshAccount(true);
      loadHistory();
      onClose();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '改单失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={true} onClose={onClose} title={`修改委托 · ${order.instId}`} footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '确认改单'}</button></>}>
      <div className="field-label">委托价格</div>
      <div className="input-wrap mb12"><input className="input num" type="number" step="any" value={px} onChange={(e) => setPx(e.target.value)} /></div>
      <div className="field-label">委托数量</div>
      <div className="input-wrap"><input className="input num" type="number" step="any" value={sz} onChange={(e) => setSz(e.target.value)} /></div>
    </Modal>
  );
}

export async function cancelOrderById(app: ReturnType<typeof useApp>, order: OrderRec) {
  if (!app.activeCred) return app.notify('info', '请先绑定 API 账户（右上角设置）');
  const ok = await app.confirmAction({
    title: '确认撤销委托',
    lines: [['交易对', order.instId], ['方向/类型', `${order.side === 'buy' ? '买入' : '卖出'} · ${order.ordType}`], ['委托价格 / 数量', `${order.px || '市价'} / ${order.sz}`]],
    confirmText: '确认撤单',
  });
  if (!ok) return;
  try {
    await privPost(app.activeCred, '/api/v5/trade/cancel-order', { instId: order.instId, ordId: order.ordId });
    app.notify('success', `已撤单 ${order.instId}`);
    app.refreshAccount(true);
    app.loadHistory();
  } catch (e) {
    app.notify('error', e instanceof Error ? e.message : '撤单失败');
  }
}

/** Execute 反手 (Reverse): close full position via close-position, then open opposite same size. */
export async function executeReverse(app: ReturnType<typeof useApp>, pos: Position) {
  if (!app.activeCred) return app.notify('info', '请先绑定 API 账户（右上角设置）');
  const ins = app.instruments[pos.instId];
  const isSpot = pos.instType === 'SPOT' || !pos.instId.endsWith('-SWAP');
  if (isSpot) return app.notify('info', '现货不支持「反手」合约操作，请使用卖出或平仓');
  const absPos = Math.abs(pos.pos);
  const long = posIsLong(pos);
  const nextSide = long ? 'sell' : 'buy';
  const openVerb = long ? '开空' : '开多';
  const tpSlOnInst = app.pendingAlgos.filter((a) => a.instId === pos.instId).map((a) => ({ instId: a.instId, algoId: a.algoId }));

  const ok = await app.confirmAction({
    title: `确认反向开仓（反手） · ${pos.instId.replace('-SWAP', '')}`,
    lines: [
      '⚠「反向开仓」不等于「平仓」或「卖出」：会先把当前仓位全部平掉，再立刻用市价开立反方向的新仓。',
      ['当前持仓', `${long ? '多仓' : '空仓'} ${fmtQty(absPos, 6)} 张（${pos.lever}x）`],
      ['第一步：平仓', `市价平掉全部 ${long ? '多仓' : '空仓'}（执行后账户该方向仓位归零）`],
      ['第二步：反向开仓', `立即市价${openVerb} ${fmtQty(absPos, 6)} 张（新仓名义价值约 ${fmtMoney(pos.notionalUsd, 2)} USD）`],
      ['原止盈止损策略', tpSlOnInst.length ? `${tpSlOnInst.length} 个相关策略单，反手前建议先手动撤单` : '无'],
    ],
    confirmText: `确认先平仓再${openVerb}`,
    riskCheckbox: '我明确区分了「平仓卖出」与「反向开仓」，确认在平仓后立即开立反方向新仓',
  });
  if (!ok) return;

  try {
    const closeBody: Record<string, unknown> = { instId: pos.instId, mgnMode: pos.mgnMode || 'cross', autoCxl: 'false' };
    if (pos.posSide && pos.posSide !== 'net') closeBody.posSide = pos.posSide;
    await privPost(app.activeCred, '/api/v5/trade/close-position', closeBody);
    app.notify('success', `第一步完成：已市价平掉原${long ? '多' : '空'}仓`);

    const openBody: Record<string, unknown> = {
      instId: pos.instId, tdMode: pos.mgnMode || 'cross', side: nextSide, ordType: 'market', sz: String(absPos),
    };
    if (app.config?.posMode === 'long_short_mode') openBody.posSide = nextSide === 'buy' ? 'long' : 'short';
    await privPost(app.activeCred, '/api/v5/trade/order', openBody);
    app.notify('success', `第二步完成：已市价${openVerb} ${fmtQty(absPos, 6)} 张`);
    app.refreshAccount(true);
    app.loadHistory();
  } catch (e) {
    app.refreshAccount(true);
    app.notify('error', `反手流程中断：${e instanceof Error ? e.message : ''}（请立即检查当前仓位方向与大小！）`);
  }
}

export function TpSlSummaryBox({
  pos,
  onOpen,
  compact = false,
}: {
  pos: Position;
  onOpen: () => void;
  compact?: boolean;
}) {
  const { instruments, pendingAlgos } = useApp();
  const ins = instruments[pos.instId];
  const info = buildTpSlSummary(pos, pendingAlgos, ins);
  if (!info) {
    return (
      <button className="btn btn-xs btn-ghost" style={{ borderStyle: 'dashed', borderColor: 'var(--line-strong)', color: 'var(--text-2)' }} onClick={onOpen}>
        + 未设置止盈止损（点击设置）
      </button>
    );
  }
  const dec = ins?.priceDecimals ?? 2;
  const fmtPnlPair = (pnl: number | null, pct: number | null) =>
    pnl !== null ? `${fmtSignedMoney(pnl)}${pct !== null ? ` (${fmtPct(pct)})` : ''}` : '--';

  if (compact) {
    return (
      <div onClick={onOpen} style={{ cursor: 'pointer', fontSize: 11.5, lineHeight: 1.45 }} title="点击修改/撤销止盈止损">
        <div className="flex gap4 wrap"><span className="tag tag-buy">TP</span><span className="num">{info.tpPrices.map((p) => fmtPrice(p, dec)).join('/') || '--'}</span></div>
        <div className="muted num">{fmtPnlPair(info.tpPnl, info.tpReturnPct)}</div>
        <div className="flex gap4 wrap mt4"><span className="tag tag-sell">SL</span><span className="num">{info.slPrices.map((p) => fmtPrice(p, dec)).join('/') || '--'}</span></div>
        <div className="muted num">{fmtPnlPair(info.slPnl, info.slReturnPct)}</div>
        <div className="txt-3" style={{ fontSize: 10.5 }}>{info.triggerTypeLabel} · {info.stateLabel}{info.count > 1 ? ` (${info.count}单)` : ''}</div>
      </div>
    );
  }

  return (
    <div className="tpsl-box">
      <div className="flex gap16 wrap">
        <div>
          <div className="flex gap6 mb4"><span className="tag tag-buy">止盈 TP</span><strong className="num-strong" style={{ fontSize: 14, color: 'var(--up)' }}>{info.tpPrices.length ? info.tpPrices.map((p) => fmtPrice(p, dec)).join(' / ') : '未设置止盈价'}</strong></div>
          <div className="hint">触发后预估盈亏：<strong className="num-strong">{fmtPnlPair(info.tpPnl, info.tpReturnPct)}</strong></div>
        </div>
        <div style={{ borderLeft: '1px solid var(--line-strong)', paddingLeft: 16 }}>
          <div className="flex gap6 mb4"><span className="tag tag-sell">止损 SL</span><strong className="num-strong" style={{ fontSize: 14, color: 'var(--down)' }}>{info.slPrices.length ? info.slPrices.map((p) => fmtPrice(p, dec)).join(' / ') : '未设置止损价'}</strong></div>
          <div className="hint">触发后预估盈亏：<strong className="num-strong" style={{ color: info.slPnl === null ? undefined : info.slPnl >= 0 ? 'var(--up)' : 'var(--down)' }}>{fmtPnlPair(info.slPnl, info.slReturnPct)}</strong></div>
        </div>
      </div>
      <div className="flex gap8">
        <span className="hint">{info.triggerTypeLabel}触发 · {info.stateLabel}{info.count > 1 ? `（${info.count} 个策略单）` : ''}</span>
        <button className="btn btn-sm" onClick={onOpen}>修改 / 管理</button>
      </div>
    </div>
  );
}

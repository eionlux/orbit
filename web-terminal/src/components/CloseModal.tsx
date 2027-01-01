import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useApp } from '../state/AppContext';
import { privPost } from '../lib/okxClient';
import { estimateClosePnl, estimateReturnPct } from '../lib/tradeMath';
import { posDir, posIsLong } from '../lib/positionSummary';
import { floorToStep, fmtMoney, fmtPrice, fmtQty, fmtSignedMoney, fmtPct } from '../lib/format';
import { Position } from '../types';

export function CloseModal({ pos, onClose }: { pos: Position | null; onClose: () => void }) {
  const { instruments, tickers, activeCred, config, notify, confirmAction, refreshAccount, loadHistory } = useApp();
  const [ordType, setOrdType] = useState<'market' | 'limit'>('market');
  const [pct, setPct] = useState(100);
  const [szStr, setSzStr] = useState('');
  const [pxStr, setPxStr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pos) return;
    setOrdType('market');
    setPct(100);
    setSzStr(String(Math.abs(pos.pos)));
    setPxStr(String(pos.markPx || tickers[pos.instId]?.last || ''));
  }, [pos?.instId, pos?.posSide]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pos) return null;
  const ins = instruments[pos.instId];
  const isSpot = pos.instType === 'SPOT' || !pos.instId.endsWith('-SWAP');
  const absPos = Math.abs(pos.pos);
  const long = posIsLong(pos);
  const closeSide = long ? 'sell' : 'buy';
  const lastPrice = tickers[pos.instId]?.last || pos.markPx || 0;
  const refPrice = ordType === 'limit' ? (Number(pxStr) || pos.markPx) : (pos.markPx || lastPrice);
  const qty = Math.min(absPos, Number(szStr) || 0);
  const dir = posDir(pos);

  const changePct = (p: number) => {
    setPct(p);
    const q = floorToStep(absPos * (p / 100), ins?.lotSz || '0.0001');
    setSzStr(p === 100 ? String(absPos) : String(q));
  };

  const pnl = qty > 0 && refPrice > 0 ? estimateClosePnl({ price: refPrice, entryPx: pos.avgPx, size: qty, dir, ins }) : null;
  const marginSlice = pos.margin > 0 && absPos > 0 ? pos.margin * (qty / absPos) : undefined;
  const roe = pnl !== null ? estimateReturnPct({ pnl, entryPx: pos.avgPx, size: qty, ins, marginSlice }) : null;

  const submit = async () => {
    if (!activeCred) return notify('info', '请先绑定 API 账户（右上角设置）');
    if (qty <= 0) return notify('error', '平仓数量必须大于 0');
    if (ordType === 'limit' && Number(pxStr) <= 0) return notify('error', '请输入有效的限价平仓价格');

    const fullMarket = ordType === 'market' && qty >= absPos * 0.999;
    const ok = await confirmAction({
      title: `${fullMarket ? '一键全平' : '平仓确认'} · ${pos.instId.replace('-SWAP', '')}`,
      lines: [
        ['仓位方向', long ? '多仓（将执行卖出/平多）' : '空仓（将执行买入/平空）'],
        ['平仓方式', ordType === 'market' ? (fullMarket ? '市价一键全平（OKX close-position）' : '市价减少仓位（reduceOnly）') : '限价平仓'],
        ['平仓数量', `${qty} ${isSpot ? (ins?.base || '币') : '张'} / 总仓 ${fmtQty(absPos, 6)}`],
        ...(ordType === 'limit' ? ([['限价委托价', fmtPrice(Number(pxStr), ins?.priceDecimals)]] as Array<[string, string]>) : []),
        ['当前参考价', fmtPrice(refPrice, ins?.priceDecimals)],
        ['预估平仓盈亏', pnl !== null ? `${fmtSignedMoney(pnl)} USD` : '--'],
        ['保证金收益率(ROE)', roe !== null ? fmtPct(roe) : '--'],
      ],
      confirmText: fullMarket ? '确认一键全平' : '确认平仓',
      riskCheckbox: fullMarket ? '一键全平将立即按市价平掉该方向全部仓位，我确认执行' : undefined,
    });
    if (!ok) return;

    setBusy(true);
    try {
      if (fullMarket) {
        const body: Record<string, unknown> = { instId: pos.instId, mgnMode: pos.mgnMode || (isSpot ? 'cash' : 'cross'), autoCxl: 'false' };
        if (pos.posSide && pos.posSide !== 'net') body.posSide = pos.posSide;
        await privPost(activeCred, '/api/v5/trade/close-position', body);
      } else {
        const body: Record<string, unknown> = {
          instId: pos.instId,
          tdMode: pos.mgnMode || (isSpot ? 'cash' : 'cross'),
          side: closeSide,
          ordType,
          sz: String(qty),
          reduceOnly: true,
        };
        if (ordType === 'limit') body.px = Number(Number(pxStr).toFixed(ins?.priceDecimals ?? 4)).toString();
        if (pos.posSide && pos.posSide !== 'net') body.posSide = pos.posSide;
        await privPost(activeCred, '/api/v5/trade/order', body);
      }
      notify('success', `平仓指令已提交（${pos.instId.replace('-SWAP', '')}）`);
      refreshAccount(true);
      loadHistory();
      onClose();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '平仓失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`平仓 · ${pos.instId.replace('-SWAP', '')}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : `确认平仓（${long ? '卖出平多' : '买入平空'}）`}</button>
        </>
      }
    >
      <div className="panel card-pad mb12" style={{ padding: 12, background: 'var(--bg-panel-2)' }}>
        <div className="flex gap6 wrap mb8">
          <strong>{pos.instId.replace('-SWAP', '')}</strong>
          <span className={long ? 'tag tag-buy' : 'tag tag-sell'}>{long ? '多' : '空'} {pos.lever}x</span>
          <span className="tag tag-muted">{pos.mgnMode === 'cross' ? '全仓' : pos.mgnMode === 'isolated' ? '逐仓' : '现金'}</span>
        </div>
        <div className="between hint"><span>持仓量</span><span className="num">{fmtQty(absPos, 8)} {isSpot ? ins?.base : '张'}</span></div>
        <div className="between hint"><span>开仓均价 / 标记价</span><span className="num">{fmtPrice(pos.avgPx, ins?.priceDecimals)} / {fmtPrice(pos.markPx || lastPrice, ins?.priceDecimals)}</span></div>
      </div>

      <div className="seg mb12" style={{ width: '100%', display: 'flex' }}>
        <button className={`seg-btn grow ${ordType === 'market' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setOrdType('market')}>市价平仓</button>
        <button className={`seg-btn grow ${ordType === 'limit' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setOrdType('limit')}>限价平仓</button>
      </div>

      <div className="field-label">平仓比例（快速选择）</div>
      <div className="pct-btns mb8">
        {[25, 50, 75, 100].map((p) => <button key={p} className={`pct-btn ${pct === p ? 'active' : ''}`} onClick={() => changePct(p)}>{p}%</button>)}
      </div>
      <div className="input-wrap mb12">
        <input className="input num" type="number" step="any" value={szStr} onChange={(e) => { setSzStr(e.target.value); setPct(absPos > 0 ? (Number(e.target.value) / absPos) * 100 : 0); }} />
        <span className="input-suffix">{isSpot ? ins?.base : '张'}</span>
      </div>

      {ordType === 'limit' && (
        <div className="input-wrap mb12">
          <input className="input num" type="number" step="any" value={pxStr} onChange={(e) => setPxStr(e.target.value)} placeholder="限价平仓价格" />
          <span className="input-suffix">{ins?.quote || 'USDT'}</span>
        </div>
      )}

      <div className="panel" style={{ padding: 12, background: 'var(--bg-panel-2)' }}>
        <div className="between mb4"><span className="txt-2">预估平仓盈亏</span><strong className="num-strong" style={{ color: pnl === null ? undefined : pnl >= 0 ? 'var(--up)' : 'var(--down)' }}>{pnl !== null ? `${fmtSignedMoney(pnl)} USD` : '--'}</strong></div>
        <div className="between mb4"><span className="txt-2">保证金收益率（ROE）</span><strong className="num-strong" style={{ color: roe === null ? undefined : roe >= 0 ? 'var(--up)' : 'var(--down)' }}>{roe !== null ? fmtPct(roe) : '--'}</strong></div>
        <div className="between"><span className="txt-2">预估平仓名义价值</span><span className="num-strong">{qty > 0 ? `${fmtMoney(qty * (ins?.contractValue || 1) * refPrice, 2)} ${ins?.quote || 'USDT'}` : '--'}</span></div>
      </div>
    </Modal>
  );
}

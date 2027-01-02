import React, { useEffect, useMemo, useState } from 'react';
import { Shield, ArrowLeftRight, ChevronDown } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { privPost } from '../lib/okxClient';
import {
  approximateLiquidationMovePct, tradeConvertAmount, tradeEstimate, tradePercentBudget,
  tradeSideBlockReason, tradeSideLabel, tradeSideVerb,
} from '../lib/tradeMath';
import { decimalsOfStep, floorToStep, fmtMoney, fmtPrice, fmtQty } from '../lib/format';
import { Instrument } from '../types';

export function OrderTicket({ instId, pickedPrice }: { instId: string; pickedPrice?: { px: string; nonce: number } | null }) {
  const app = useApp();
  const {
    instruments, tickers, activeCred, config, account, spotBalanceMap, accountReady, accountError,
    notify, confirmAction, refreshAccount, loadHistory, navigate, selectedType, setSelectedType, setSelectedInstId,
  } = app;

  const ins = instruments[instId];
  const type = instId.endsWith('-SWAP') ? 'SWAP' : selectedType;
  const isSwap = type === 'SWAP';

  const [mgnMode, setMgnMode] = useState<'cross' | 'isolated'>('cross');
  const spotMargin = false;
  const [levOpen, setLevOpen] = useState(false);
  const [ordType, setOrdType] = useState<'limit' | 'market'>('limit');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [inQuote, setInQuote] = useState(false);
  const [priceStr, setPriceStr] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [pct, setPct] = useState(0);
  const [leverage, setLeverage] = useState(5);
  const [busy, setBusy] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);

  const [tpEnabled, setTpEnabled] = useState(false);
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [tpOrdPrice, setTpOrdPrice] = useState('');
  const [slOrdPrice, setSlOrdPrice] = useState('');
  const [triggerType, setTriggerType] = useState('last');

  const ticker = tickers[instId];
  const lastPrice = ticker?.last || 0;

  // 杠杆非线性进度条：0~50% 对应 1x~10x，50~100% 对应 10x~maxLever
  const maxLever = Math.max(10, Math.min(125, Number(ins?.maxLever) || 100));
  const levToSlider = (lv: number) => {
    const l = Math.max(1, Math.min(maxLever, lv));
    return l <= 10 ? ((l - 1) / 9) * 50 : 50 + ((l - 10) / (maxLever - 10)) * 50;
  };
  const sliderToLev = (v: number) => {
    const raw = v <= 50 ? 1 + (v / 50) * 9 : 10 + ((v - 50) / 50) * (maxLever - 10);
    return Math.max(1, Math.min(maxLever, Math.round(raw)));
  };
  useEffect(() => {
    if (leverage > maxLever) setLeverage(maxLever);
  }, [maxLever, leverage]);

  useEffect(() => {
    // Default limit price from latest ticker when switching instrument
    if (lastPrice > 0) {
      setPriceStr(lastPrice.toFixed(ins?.priceDecimals ?? 2));
    } else {
      setPriceStr('');
    }
    setAmountStr('');
    setPct(0);
    setTpPrice(''); setSlPrice(''); setTpOrdPrice(''); setSlOrdPrice('');
    setTpEnabled(false);
    setLeverage(5);
  }, [instId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (pickedPrice && pickedPrice.px) {
      setOrdType('limit');
      setPriceStr(pickedPrice.px);
    }
  }, [pickedPrice?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (ordType === 'limit' && !priceStr && lastPrice > 0) {
      setPriceStr(lastPrice.toFixed(ins?.priceDecimals ?? 2));
    }
  }, [ordType, lastPrice, ins?.priceDecimals]); // eslint-disable-line react-hooks/exhaustive-deps

  const effectivePrice = ordType === 'market' ? lastPrice : (Number(priceStr) || lastPrice);
  const amount = Number(amountStr) || 0;
  const spotLev = !isSwap && spotMargin;
  const tdMode = isSwap ? mgnMode : (spotMargin ? mgnMode : 'cash');

  const est = useMemo(() => tradeEstimate({
    type, side, orderType: ordType, inQuote, amount,
    price: effectivePrice || 0, contractValue: ins?.contractValue || 1,
    lotSz: ins?.lotSz || '0.0001', leverage, spotMargin,
  }), [type, side, ordType, inQuote, amount, effectivePrice, ins?.contractValue, ins?.lotSz, leverage, spotMargin]);

  const quoteBalance = spotBalanceMap[type === 'SPOT' ? ins?.quote || 'USDT' : 'USDT'] ?? 0;
  const baseBalance = spotBalanceMap[ins?.base || ''] ?? 0;
  const availableMargin = (account?.availEq ?? 0) > 0 ? (account?.availEq ?? 0) : (spotBalanceMap['USDT'] ?? 0);

  const blockReason = tradeSideBlockReason({
    type, side, acctLv: config?.acctLv || '', accountReady,
    spotBaseAvailable: baseBalance, base: ins?.base || '',
  });

  const tpSlProblem = useMemo(() => {
    if (!tpEnabled) return null;
    const tp = Number(tpPrice) || 0;
    const sl = Number(slPrice) || 0;
    if (tp <= 0 && sl <= 0) return '请填写止盈触发价或止损触发价';
    const ref = effectivePrice || lastPrice;
    if (ref > 0) {
      const isBuy = side === 'buy';
      if (isBuy) {
        if (tp > 0 && tp <= ref) return `买入/做多止盈触发价(${tp})应高于当前参考价(${fmtPrice(ref, ins?.priceDecimals)})`;
        if (sl > 0 && sl >= ref) return `买入/做多止损触发价(${sl})应低于当前参考价(${fmtPrice(ref, ins?.priceDecimals)})`;
      } else {
        if (tp > 0 && tp >= ref) return `卖出/做空止盈触发价(${tp})应低于当前参考价(${fmtPrice(ref, ins?.priceDecimals)})`;
        if (sl > 0 && sl <= ref) return `卖出/做空止损触发价(${sl})应高于当前参考价(${fmtPrice(ref, ins?.priceDecimals)})`;
      }
    }
    return null;
  }, [tpEnabled, tpPrice, slPrice, effectivePrice, lastPrice, side, ins?.priceDecimals]);

  const switchType = (next: 'SPOT' | 'SWAP') => {
    if (next === type) return;
    setSelectedType(next);
    const base = ins?.base || instId.split('-')[0] || 'BTC';
    const candidate = next === 'SWAP' ? `${base}-USDT-SWAP` : `${base}-USDT`;
    if (instruments[candidate]) setSelectedInstId(candidate, false);
    else {
      const fallback = Object.values(instruments).find((i) => i.instType === next && i.quote === 'USDT');
      if (fallback) setSelectedInstId(fallback.instId, false);
    }
  };

  const handlePercent = (p: number) => {
    setPct(p);
    if (!ins) return;
    const b = tradePercentBudget({
      type, side, pct: p, availableMargin, quoteBalance, baseBalance,
      leverage, spotMargin, price: effectivePrice, contractValue: ins.contractValue, lotSz: ins.lotSz,
    });
    if (isSwap) {
      setAmountStr(inQuote ? String(Math.floor(b.quoteBudget * 100) / 100) : String(b.contracts));
    } else {
      const baseQty = floorToStep(b.quoteBudget / (effectivePrice || 1), ins.lotSz);
      setAmountStr(inQuote ? String(Math.floor(b.quoteBudget * 100) / 100) : String(baseQty));
    }
  };

  const toggleUnit = (nextInQuote: boolean) => {
    if (nextInQuote === inQuote) return;
    if (amount > 0 && ins && effectivePrice > 0) {
      const val = nextInQuote
        ? (isSwap ? amount * ins.contractValue * effectivePrice : amount * effectivePrice)
        : (isSwap ? floorToStep(amount / (effectivePrice * ins.contractValue), ins.lotSz) : floorToStep(amount / effectivePrice, ins.lotSz));
      setAmountStr(val > 0 ? String(Number(val.toFixed(nextInQuote ? 2 : ins.sizeDecimals))) : '');
    }
    setInQuote(nextInQuote);
  };

  const applyLeverage = async () => {
    if (!activeCred || !ins) return app.notify('info', '请先绑定 API 账户后再同步杠杆设置');
    const leverInt = Math.max(1, Math.min(125, Math.round(leverage)));
    const ok = await confirmAction({
      title: '设置 OKX 账户杠杆倍数',
      lines: [
        ['交易对 / 币种', isSwap ? ins.instId : ins.quote],
        ['保证金模式', mgnMode === 'cross' ? '全仓' : '逐仓'],
        ['杠杆倍数', `${leverInt}x`],
      ],
      confirmText: `设为 ${leverInt}x`,
    });
    if (!ok) return;
    try {
      const body: Record<string, unknown> = { lever: String(leverInt), mgnMode };
      if (isSwap || mgnMode === 'isolated') body.instId = ins.instId;
      if (mgnMode === 'cross' && !isSwap) body.ccy = ins.quote;
      await privPost(activeCred, '/api/v5/account/set-leverage', body);
      app.notify('success', `杠杆已设为 ${leverInt}x`);
      refreshAccount(true);
    } catch (e) {
      app.notify('error', e instanceof Error ? e.message : '设置杠杆失败');
    }
  };

  const unitLabel = isSwap ? (inQuote ? ins?.quote || 'USDT' : '张') : (inQuote ? (ins?.quote || 'USDT') : (ins?.base || 'BTC'));
  const sideLabel = tradeSideLabel(type, side);
  const sideVerb = tradeSideVerb(type, side);

  const submit = async (sideOverride: 'buy' | 'sell') => {
    if (busy) return;
    const side = sideOverride;
    const blockReason = tradeSideBlockReason({
      type, side, acctLv: config?.acctLv || '', accountReady,
      spotBaseAvailable: baseBalance, base: ins?.base || '',
    });
    if (!activeCred) {
      notify('info', '请先添加或启用 API 账户');
      navigate('settings');
      return;
    }
    if (!ins) return notify('error', '交易对信息未加载完成');
    if (blockReason) return notify('error', blockReason);
    if (ordType === 'limit' && Number(priceStr) <= 0) return notify('error', '请输入有效的限价价格');
    if (amount <= 0) return notify('error', '请输入下单数量或金额');
    if (tpEnabled && type === 'SPOT' && side === 'sell') return notify('error', '现货卖出不支持随单止盈止损，请下单后在持仓/策略面板单独挂出');
    // Validate TP/SL against the clicked direction
    const localTpProblem = (() => {
      if (!tpEnabled) return null;
      const tp = Number(tpPrice) || 0;
      const sl = Number(slPrice) || 0;
      if (tp <= 0 && sl <= 0) return '请填写止盈触发价或止损触发价';
      const ref = effectivePrice || lastPrice;
      if (ref > 0) {
        if (side === 'buy') {
          if (tp > 0 && tp <= ref) return '买入/做多止盈触发价应高于参考价';
          if (sl > 0 && sl >= ref) return '买入/做多止损触发价应低于参考价';
        } else {
          if (tp > 0 && tp >= ref) return '卖出/做空止盈触发价应低于参考价';
          if (sl > 0 && sl <= ref) return '卖出/做空止损触发价应高于参考价';
        }
      }
      return null;
    })();
    if (localTpProblem) return notify('error', localTpProblem);

    const price = effectivePrice;
    if (!price || price <= 0) return notify('error', '无法获取最新价，请稍后再试');

    const body: Record<string, unknown> = {
      instId: ins.instId,
      tdMode,
      side,
      ordType,
    };
    let displaySzLabel = '';
    let notionalForRisk = est.notional;
    let algoBody: Record<string, unknown> | null = null;

    if (isSwap) {
      if (ins.contractValue <= 0) return notify('error', '合约面值缺失，无法计算张数');
      const contracts = est.contracts;
      const minSize = Number(ins.minSz) || Number(ins.lotSz) || 0.1;
      if (contracts < minSize || contracts <= 0) {
        return notify('error', `最小下单量为 ${ins.minSz} 张（约 ${fmtPrice(minSize * ins.contractValue * price, 2)} ${ins.quote}）`);
      }
      body.sz = fmtQty(contracts, decimalsOfStep(ins.lotSz)) === '--' ? String(contracts) : String(contracts);
      if (ordType === 'limit') body.px = Number(priceStr).toFixed(ins.priceDecimals);
      if (config?.posMode === 'long_short_mode') body.posSide = side === 'buy' ? 'long' : 'short';
      if (reduceOnly) body.reduceOnly = true;
      displaySzLabel = `${contracts} 张 ≈ ${fmtQty(contracts * ins.contractValue, 6)} ${ins.base}`;

      if (tpEnabled && (tpPrice || slPrice)) {
        const attach: Record<string, string> = {};
        if (Number(tpPrice) > 0) {
          attach.tpTriggerPx = String(Number(tpPrice));
          attach.tpOrdPx = Number(tpOrdPrice) > 0 ? String(Number(tpOrdPrice)) : '-1';
          attach.tpTriggerPxType = triggerType;
        }
        if (Number(slPrice) > 0) {
          attach.slTriggerPx = String(Number(slPrice));
          attach.slOrdPx = Number(slOrdPrice) > 0 ? String(Number(slOrdPrice)) : '-1';
          attach.slTriggerPxType = triggerType;
        }
        body.attachAlgoOrds = [attach];
      }
    } else {
      const lot = ins.lotSz;
      const minSize = Number(ins.minSz) || Number(lot);
      if (!spotMargin && ordType === 'market' && side === 'buy' && inQuote) {
        if (amount < minSize * price) return notify('error', `下单金额低于最小限制（约 ${fmtPrice(minSize * price, 2)} ${ins.quote}）`);
        body.sz = String(Number(amount.toFixed(6)));
        body.tgtCcy = 'quote_ccy';
        displaySzLabel = `${fmtMoney(amount, 2)} ${ins.quote}（≈ ${fmtQty(est.baseQty, 6)} ${ins.base}）`;
      } else {
        const rounded = floorToStep(inQuote ? amount / price : amount, lot);
        if (rounded < minSize || rounded <= 0) return notify('error', `最小下单量为 ${ins.minSz} ${ins.base}`);
        if (side === 'sell' && !spotMargin && rounded > baseBalance + 1e-9) return notify('error', `可用 ${ins.base} 不足（当前可用 ${fmtQty(baseBalance, 8)}）`);
        body.sz = rounded.toFixed(ins.sizeDecimals);
        if (ordType === 'limit') body.px = Number(priceStr).toFixed(ins.priceDecimals);
        // Critical: NEVER attach tgtCcy on margin orders (OKX rejects whole request)
        if (!spotMargin && ordType === 'market') body.tgtCcy = 'base_ccy';
        if (spotMargin && mgnMode === 'cross') body.ccy = ins.quote;
        notionalForRisk = rounded * price;
        displaySzLabel = `${rounded.toFixed(ins.sizeDecimals)} ${ins.base}`;

        if (tpEnabled && (tpPrice || slPrice)) {
          const closeQty = floorToStep(rounded * 0.999, lot);
          if (closeQty >= minSize) {
            algoBody = {
              instId: ins.instId, tdMode, side: 'sell', ordType: 'conditional',
              sz: closeQty.toFixed(ins.sizeDecimals),
              ...(Number(tpPrice) > 0 ? { tpTriggerPx: String(Number(tpPrice)), tpOrdPx: Number(tpOrdPrice) > 0 ? String(Number(tpOrdPrice)) : '-1', tpTriggerPxType: triggerType } : {}),
              ...(Number(slPrice) > 0 ? { slTriggerPx: String(Number(slPrice)), slOrdPx: Number(slOrdPrice) > 0 ? String(Number(slOrdPrice)) : '-1', slTriggerPxType: triggerType } : {}),
            };
          }
        }
      }
    }

    const highLeverage = (isSwap || spotMargin) && leverage >= 20;
    const large = notionalForRisk >= 10000;
    const marketOrder = ordType === 'market';
    const riskAny = marketOrder || highLeverage || large;
    const movePct = approximateLiquidationMovePct(leverage);

    const lines: Array<string | [string, string]> = [
      ['交易对', ins.instId],
      ['类型', type === 'SPOT' ? (spotMargin ? `现货杠杆(${tdMode === 'cross' ? '全仓' : '逐仓'})` : '现货现金') : `永续合约(${mgnMode === 'cross' ? '全仓' : '逐仓'} ${leverage}x)`],
      ['方向', `${sideLabel}（${sideVerb}）`],
      ['委托价格', ordType === 'market' ? `市价（参考 ${fmtPrice(price, ins.priceDecimals)}）` : fmtPrice(Number(priceStr), ins.priceDecimals)],
      ['下单数量', displaySzLabel],
      ['预估成交额', `${fmtMoney(notionalForRisk, 2)} ${ins.quote}`],
      ['预估手续费', est.ready ? `${fmtMoney(est.fee, 4)} ${ins.quote}（0.10% 费率估算）` : '--'],
    ];
    if (isSwap || spotMargin) lines.push(['预估保证金', est.ready ? `${fmtMoney(est.margin, 2)} ${ins.quote}` : '--']);
    if (tpPrice || slPrice) lines.push(['止盈 / 止损', `止盈 ${tpPrice || '--'} / 止损 ${slPrice || '--'}（委托价留空按市价触发）`]);

    const ok = await confirmAction({
      title: `确认${sideLabel}`,
      lines,
      confirmText: `确认${sideVerb}`,
      riskCheckbox: riskAny ? '我已确认价格与数量无误，并理解市价滑点、高杠杆强平及大额成交风险' : undefined,
      riskNote: riskAny
        ? `本单属于${marketOrder ? '市价单' : ''}${highLeverage ? '高杠杆单' : ''}${large ? '大额订单' : ''}。${(isSwap || spotMargin) ? `${leverage}x 杠杆下标的反向波动约 ${movePct.toFixed(2)}% 即接近强平区间（简化估算，不含维持保证金率）。` : '请留意成交滑点。'}`
        : undefined,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const res = await privPost<{ ordId?: string }>(activeCred, '/api/v5/trade/order', body);
      const ordId = res?.[0]?.ordId || '';
      notify('success', `下单成功 · ${ordId ? '订单号 ' + ordId.slice(0, 12) : ins.instId}`);
      if (algoBody) {
        try {
          await privPost(activeCred, '/api/v5/trade/order-algo', algoBody);
          notify('success', '主单成交后止盈止损策略已挂出');
        } catch (e2) {
          notify('error', `主单已成功，但止盈止损挂出失败：${e2 instanceof Error ? e2.message : ''}`);
        }
      }
      setAmountStr('');
      setPct(0);
      setTpPrice(''); setSlPrice(''); setTpEnabled(false);
      refreshAccount(true);
      loadHistory();
    } catch (e) {
      // Keep user inputs intact on failure per requirement
      notify('error', e instanceof Error ? e.message : '下单失败，请检查参数');
    } finally {
      setBusy(false);
    }
  };

  const availDisplay = type === 'SPOT' && side === 'sell' && !spotMargin
    ? `${fmtQty(baseBalance, 8)} ${ins?.base || ''}`
    : `${fmtMoney(isSwap || spotMargin ? availableMargin : quoteBalance, 2)} ${ins?.quote || 'USDT'}`;

return (
    <div className="ticket-body">
      <div className="seg mb8" style={{ width: '100%', display: 'flex' }}>
        <button className={`seg-btn grow ${type === 'SPOT' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => switchType('SPOT')}>现货</button>
        <button className={`seg-btn grow ${type === 'SWAP' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => switchType('SWAP')}>永续</button>
      </div>

      {isSwap && (
        <>
          <div className="between mb8">
            <div className="seg">
              <button className={`seg-btn ${mgnMode === 'cross' ? 'active' : ''}`} onClick={() => setMgnMode('cross')}>全仓</button>
              <button className={`seg-btn ${mgnMode === 'isolated' ? 'active' : ''}`} onClick={() => setMgnMode('isolated')}>逐仓</button>
            </div>
            <div className="flex gap6" style={{ alignItems: 'center' }}>
              <button
                type="button"
                className={`leverage-chip ${levOpen ? 'active' : ''}`}
                data-testid="lev-toggle"
                style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="点击展开杠杆进度条"
                onClick={() => setLevOpen((v) => !v)}
              >
                <strong className="num">{leverage}x</strong>
                <ChevronDown size={12} />
              </button>
              <button className="btn btn-xs" onClick={applyLeverage} title="把当前杠杆倍数同步设置到 OKX 账户">同步</button>
            </div>
          </div>

          {levOpen && (
            <div className="lev-pop" data-testid="lev-slider-panel">
              <div className="between mb4" style={{ fontSize: 12 }}>
                <span className="txt-2">杠杆倍数（拖动调节）</span>
                <div className="flex gap4" style={{ alignItems: 'center' }}>
                  <input
                    type="number"
                    className="input num"
                    style={{ width: 68, padding: '2px 6px', fontSize: 12, textAlign: 'right' }}
                    min={1}
                    max={maxLever}
                    value={leverage}
                    onChange={(e) => setLeverage(Math.max(1, Math.min(maxLever, Math.round(Number(e.target.value) || 1))))}
                  />
                  <span className="txt-2">x</span>
                </div>
              </div>
              <input
                type="range"
                className="mono-slider"
                data-testid="lev-slider"
                min={0}
                max={100}
                step={0.5}
                value={levToSlider(leverage)}
                onChange={(e) => setLeverage(sliderToLev(Number(e.target.value)))}
              />
              <div className="lev-scale" style={{ position: 'relative', height: 16 }}>
                <span style={{ position: 'absolute', left: 0 }}>1x</span>
                <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>10x</span>
                <span style={{ position: 'absolute', right: 0 }}>{maxLever}x</span>
              </div>
            </div>
          )}
        </>
      )}

      <div className="seg mb8" style={{ width: '100%', display: 'flex' }} data-testid="order-side-switch">
        <button className={`seg-btn grow ${side === 'buy' ? 'seg-buy-active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setSide('buy')}>
          {isSwap ? '做多' : '买入'}
        </button>
        <button className={`seg-btn grow ${side === 'sell' ? 'seg-sell-active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setSide('sell')}>
          {isSwap ? '做空' : '卖出'}
        </button>
      </div>

      <div className="seg mb8" style={{ width: '100%', display: 'flex' }} data-testid="order-type-switch">
        <button className={`seg-btn grow ${ordType === 'limit' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setOrdType('limit')}>限价委托</button>
        <button className={`seg-btn grow ${ordType === 'market' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setOrdType('market')}>市价委托</button>
      </div>

      <div className="mb4 flex between">
        <span className="field-label" style={{ margin: 0 }}>{ordType === 'limit' ? '委托价格' : '市价成交'}</span>
        {ordType === 'limit' && <button className="btn btn-xs btn-ghost" onClick={() => lastPrice && setPriceStr(lastPrice.toFixed(ins?.priceDecimals ?? 2))}>最新价</button>}
      </div>
      <div className="input-wrap mb8">
        {ordType === 'limit' ? (
          <input className="input num" type="number" step="any" placeholder="输入价格" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} />
        ) : (
          <input className="input" readOnly value={lastPrice > 0 ? `≈ ${fmtPrice(lastPrice, ins?.priceDecimals)}（按市价最优成交）` : '市价（待成交）'} style={{ color: 'var(--text-2)' }} />
        )}
        {ordType === 'limit' && <span className="input-suffix">{ins?.quote || 'USDT'}</span>}
      </div>

      <div className="flex between mb4">
        <span className="field-label" style={{ margin: 0 }}>数量 / 金额</span>
        <div className="seg" style={{ padding: 1 }}>
          <button className={`seg-btn ${!inQuote ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => toggleUnit(false)}>
            {isSwap ? `按张数` : `按 ${ins?.base || '币'} 数`}
          </button>
          <button className={`seg-btn ${inQuote ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => toggleUnit(true)}>按金额</button>
        </div>
      </div>
      <div className="input-wrap mb8">
        <input className="input num" type="number" step="any" placeholder={!inQuote && isSwap ? `输入张数（1 张 ≈ ${ins?.contractValue ?? 1} ${ins?.base}）` : '输入数量'} value={amountStr} onChange={(e) => { setAmountStr(e.target.value); setPct(0); }} />
        <span className="input-suffix">{unitLabel}</span>
      </div>

      <input type="range" className="mono-slider" min={0} max={100} step={1} value={pct} onChange={(e) => handlePercent(Number(e.target.value))} />
      <div className="pct-btns mb8">
        {[25, 50, 75, 100].map((p) => (
          <button key={p} className={`pct-btn ${pct === p ? 'active' : ''}`} onClick={() => handlePercent(p)}>{p}%</button>
        ))}
      </div>

      <div className="between mb8" style={{ fontSize: 12 }}>
        <span className="txt-2">可用余额</span>
        <div className="flex gap6" style={{ alignItems: 'center' }}>
          <span className="num-strong">{accountError ? `读取失败：${accountError}` : (accountReady ? availDisplay : (activeCred ? '加载中…' : '--（未绑定）'))}</span>
          <button className="btn btn-ghost btn-xs" title="资金划转" onClick={() => navigate('assets', { tab: 'transfer' })}><ArrowLeftRight size={12} /></button>
        </div>
      </div>

      <div data-testid="order-est-box" style={{ background: 'var(--bg-panel-2)', border: '1px solid var(--line)', borderRadius: 5, padding: '7px 9px', fontSize: 12 }} className="mb8">
        <div className="between mb4"><span className="txt-2">预估手续费</span><span className="num-strong">{est.ready ? `${fmtMoney(est.fee, 4)} ${ins?.quote}` : '--'}</span></div>
        <div className="between"><span className="txt-2">预估保证金</span><span className="num-strong">{est.ready ? `${fmtMoney(est.margin, 2)} ${ins?.quote}` : '--'}</span></div>
      </div>

      {isSwap && (
        <label className="flex gap6 mb8" style={{ fontSize: 12, cursor: 'pointer', alignItems: 'center' }}>
          <input type="checkbox" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} style={{ accentColor: 'var(--text-1)' }} />
          <span>只减仓（平仓方向不反向开仓）</span>
        </label>
      )}

      {!(type === 'SPOT' && side === 'sell') ? (
        <div className="mb8" style={{ border: '1px solid var(--line)', borderRadius: 5, padding: 8 }}>
          <label className="flex gap6" style={{ cursor: 'pointer', fontWeight: 600, fontSize: 12.5, alignItems: 'center' }}>
            <input type="checkbox" data-testid="tpsl-toggle" checked={tpEnabled} onChange={(e) => setTpEnabled(e.target.checked)} style={{ accentColor: 'var(--text-1)' }} />
            <span>止盈止损</span>
          </label>
          {tpEnabled && (
            <div className="mt8">
              <div className="between mb4" style={{ fontSize: 11.5 }}>
                <span className="muted">触发参考类型</span>
                <select className="select" style={{ width: 110, padding: '3px 6px', fontSize: 11.5 }} value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
                  <option value="last">最新价</option>
                  <option value="mark">标记价</option>
                  <option value="index">指数价</option>
                </select>
              </div>
              <div className="input-wrap mb4"><input className="input num" type="number" step="any" placeholder="止盈触发价" value={tpPrice} onChange={(e) => setTpPrice(e.target.value)} /><span className="input-suffix">止盈</span></div>
              <div className="input-wrap mb4"><input className="input num" type="number" step="any" placeholder="止盈委托价（留空=市价）" value={tpOrdPrice} onChange={(e) => setTpOrdPrice(e.target.value)} /></div>
              <div className="input-wrap mb4"><input className="input num" type="number" step="any" placeholder="止损触发价" value={slPrice} onChange={(e) => setSlPrice(e.target.value)} /><span className="input-suffix">止损</span></div>
              <div className="input-wrap"><input className="input num" type="number" step="any" placeholder="止损委托价（留空=市价）" value={slOrdPrice} onChange={(e) => setSlOrdPrice(e.target.value)} /></div>
              {type === 'SPOT' && <div className="muted mt4" style={{ fontSize: 11 }}>现货买入成交后自动挂出止盈止损策略。</div>}
              {tpSlProblem && <div className="mt4" style={{ fontSize: 11.5, color: 'var(--text-1)', fontWeight: 600 }}>⚠ {tpSlProblem}</div>}
            </div>
          )}
        </div>
      ) : (
        <div className="muted mb8" style={{ fontSize: 11 }}>提示：现货卖出可先在持仓面板对持仓单独挂止盈止损。</div>
      )}

      {blockReason && (
        <div className="error-banner mb8" style={{ fontSize: 11.5, lineHeight: 1.5, display: 'block' }}>{blockReason}</div>
      )}

      <div className="flex gap8">
        <button
          className="btn btn-lg side-buy-btn"
          style={{ padding: '9px 0' }}
          disabled={busy || Boolean(tradeSideBlockReason({ type, side: 'buy', acctLv: config?.acctLv || '', accountReady, spotBaseAvailable: baseBalance, base: ins?.base || '' }))}
          onClick={() => submit('buy')}
        >
          {busy ? '提交中…' : tradeSideVerb(type, 'buy')}
        </button>
        <button
          className="btn btn-lg side-sell-btn"
          style={{ padding: '9px 0' }}
          disabled={busy || Boolean(tradeSideBlockReason({ type, side: 'sell', acctLv: config?.acctLv || '', accountReady, spotBaseAvailable: baseBalance, base: ins?.base || '' }))}
          onClick={() => submit('sell')}
        >
          {busy ? '提交中…' : tradeSideVerb(type, 'sell')}
        </button>
      </div>
      <div className="muted mt4 flex gap4" style={{ fontSize: 10.5, alignItems: 'flex-start' }}>
        <Shield size={12} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>密钥仅在浏览器本地签名，不经服务器明文传输。</span>
      </div>
    </div>
  );
}


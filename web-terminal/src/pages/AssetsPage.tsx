import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { RefreshCw, Copy, Check, QrCode, Upload, ArrowLeftRight, Search, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { privGet, privPost } from '../lib/okxClient';
import { fmtMoney, fmtPrice, fmtQty, shortInst, timeStr } from '../lib/format';
import { CurrencyChain } from '../types';

type Tab = 'overview' | 'transfer' | 'withdraw' | 'deposit' | 'borrow' | 'bills';

export function AssetsPage() {
  const app = useApp();
  const { activeCred, account, funding, fundingLoading, loadFunding, accountLoading, refreshAccount, notify, confirmAction, pageParam, clearPageParam, navigate } = app;
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    if (pageParam && ['overview', 'transfer', 'withdraw', 'deposit', 'borrow', 'bills'].includes(pageParam)) {
      setTab(pageParam as Tab);
      clearPageParam();
    }
  }, [pageParam, clearPageParam]);

  useEffect(() => {
    if (activeCred && (tab === 'transfer' || tab === 'withdraw' || tab === 'deposit')) loadFunding();
  }, [tab, activeCred, loadFunding]);

  if (!activeCred) {
    return (
      <div className="page-wrap">
        <h1 className="page-title">资产中心</h1>
        <div className="panel state-box mt16">
          <div className="mb12">请先解锁 API 保险库以查看与操作资产</div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('settings')}>去解锁 / 添加 API 账户</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrap">
      <div className="between wrap mb16">
        <div><h1 className="page-title">资产中心</h1><div className="muted">交易账户、资金账户、划转、提币/内部转币、二维码收款、借贷与账单</div></div>
        <button className="btn" onClick={() => { refreshAccount(true); loadFunding(); }}><RefreshCw size={14} className={accountLoading || fundingLoading ? 'spin' : ''} /> 刷新资产</button>
      </div>

      <div className="tabs-line mb16">
        {([
          ['overview', '资产总览'], ['transfer', '划转（资金 ⇄ 交易）'], ['withdraw', '提币 / 转币'], ['deposit', '收款 / 充币地址'], ['borrow', '借币与还币'], ['bills', '账单与充提记录'],
        ] as Array<[Tab, string]>).map(([k, label]) => (
          <button key={k} className={`tab-line-btn ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab />}
      {tab === 'transfer' && <TransferTab />}
      {tab === 'withdraw' && <WithdrawTab />}
      {tab === 'deposit' && <DepositTab />}
      {tab === 'borrow' && <BorrowTab />}
      {tab === 'bills' && <BillsTab />}
    </div>
  );
}

function OverviewTab() {
  const { account, activeCred } = useApp();
  const [search, setSearch] = useState('');
  const [hideSmall, setHideSmall] = useState(true);
  const { navigate } = useApp();
  const details = (account?.details || []).filter((d) => (!hideSmall || d.eqUsd >= 1 || d.liab > 0) && (!search || d.ccy.includes(search.trim().toUpperCase())));

  return (
    <div className="panel">
      <div style={{ padding: '14px 16px' }} className="flex between wrap gap12">
        <div className="flex gap16 wrap">
          <div><div className="muted">交易账户总估值</div><div className="num-strong" style={{ fontSize: 22 }}>${fmtMoney(account?.totalEq)}</div></div>
          <div><div className="muted">可用保证金权益</div><div className="num-strong" style={{ fontSize: 22 }}>${fmtMoney(account?.availEq)}</div></div>
        </div>
        <div className="flex gap8">
          <label className="flex gap4 hint" style={{ cursor: 'pointer' }}><input type="checkbox" checked={hideSmall} onChange={(e) => setHideSmall(e.target.checked)} />隐藏小于 1 USD 资产</label>
          <div className="input-wrap" style={{ width: 170 }}><input className="input" style={{ padding: '4px 8px' }} placeholder="搜索币种" value={search} onChange={(e) => setSearch(e.target.value.toUpperCase())} />{search && <button className="btn btn-ghost btn-xs" onClick={() => setSearch('')}><X size={12} /></button>}</div>
        </div>
      </div>
      {!activeCred ? null : details.length === 0 ? <div className="state-box">{account ? '暂无匹配资产' : '资产加载中…'}</div> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>币种</th><th>总权益</th><th>可用</th><th>冻结/占用</th><th>估值 (USD)</th><th>占比</th><th>负债</th></tr></thead>
            <tbody>
              {details.map((d) => {
                const pct = account && account.totalEq > 0 ? (d.eqUsd / account.totalEq) * 100 : 0;
                return (
                  <tr key={d.ccy}>
                    <td><strong>{d.ccy}</strong></td>
                    <td className="num">{fmtQty(d.eq, 8)}</td>
                    <td className="num">{fmtQty(d.avail, 8)}</td>
                    <td className="num txt-2">{fmtQty(d.frozen, 8)}</td>
                    <td className="num-strong">${fmtMoney(d.eqUsd)}</td>
                    <td style={{ minWidth: 120 }}>
                      <div className="flex gap6"><div className="bar-track grow" style={{ height: 5, background: 'var(--bg-active)', borderRadius: 3, overflow: 'hidden' }}><div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: 'var(--text-1)' }} /></div><span className="muted price">{pct.toFixed(1)}%</span></div>
                    </td>
                    <td className="num">{d.liab > 0 ? <span className="tag tag-outline">{fmtQty(d.liab, 6)}</span> : '--'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TransferTab() {
  const { account, funding, activeCred, loadFunding, refreshAccount, notify, confirmAction } = useApp();
  const [fromType, setFromType] = useState<'6' | '18'>('6'); // 6 资金 18 交易
  const [ccy, setCcy] = useState('USDT');
  const [amt, setAmt] = useState('');
  const [busy, setBusy] = useState(false);

  const toType = fromType === '6' ? '18' : '6';
  const avail = fromType === '6'
    ? Number(funding.find((f) => f.ccy === ccy)?.availBal || 0)
    : (account?.details.find((d) => d.ccy === ccy)?.avail || 0);

  const submit = async () => {
    if (!activeCred) return;
    const a = Number(amt);
    if (!a || a <= 0) return notify('error', '请输入有效划转数量');
    if (a > avail + 1e-8) return notify('error', `划转数量超过可用余额（可用 ${fmtQty(avail, 8)} ${ccy}）`);
    const ok = await confirmAction({
      title: '确认资产划转',
      lines: [['划转方向', fromType === '6' ? '资金账户 → 交易账户' : '交易账户 → 资金账户'], ['币种', ccy], ['划转数量', String(a)], ['来源可用余额', fmtQty(avail, 8)]],
      confirmText: '确认划转',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await privPost(activeCred, '/api/v5/asset/transfer', { ccy, amt: String(a), from: fromType, to: toType, loanTrans: 'false', omitPosRisk: 'false' });
      notify('success', `划转成功：${a} ${ccy}`);
      setAmt('');
      loadFunding();
      refreshAccount(true);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '划转失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel card-pad" style={{ maxWidth: 620 }}>
      <div className="seg mb16" style={{ width: '100%', display: 'flex' }}>
        <button className={`seg-btn grow ${fromType === '6' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setFromType('6')}>资金 → 交易</button>
        <button className={`seg-btn grow ${fromType === '18' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setFromType('18')}>交易 → 资金</button>
      </div>
      <div className="field-label">币种</div>
      <div className="input-wrap mb12">
        <input className="input" value={ccy} onChange={(e) => setCcy(e.target.value.toUpperCase())} list="transfer-ccys" />
        <datalist id="transfer-ccys">
          {['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP'].map((c) => <option key={c} value={c} />)}
        </datalist>
      </div>
      <div className="field-label">划转数量</div>
      <div className="input-wrap mb8">
        <input className="input num" type="number" step="any" placeholder={`来源可用 ${fmtQty(avail, 8)}`} value={amt} onChange={(e) => setAmt(e.target.value)} />
        <span className="input-suffix">{ccy}</span>
      </div>
      <div className="between mb16">
        <span className="hint">可用 {fmtQty(avail, 8)} {ccy}</span>
        <button className="btn btn-xs btn-ghost" onClick={() => setAmt(String(Math.floor(avail * 1e6) / 1e6))}>全部划转</button>
      </div>
      <button className="btn btn-primary btn-lg" disabled={busy} onClick={submit}><ArrowLeftRight size={15} /> {busy ? '划转中…' : '确认划转'}</button>
    </div>
  );
}

type RecvKind = 'auto' | 'uid' | 'email' | 'phone';

function WithdrawTab() {
  const { activeCred, funding, loadFunding, notify, confirmAction, refreshAccount } = useApp();
  const [mode, setMode] = useState<'internal' | 'chain'>('internal');
  const [ccy, setCcy] = useState('USDT');
  const [amt, setAmt] = useState('');
  const [recvKind, setRecvKind] = useState<RecvKind>('auto');
  const [toAddr, setToAddr] = useState('');
  const [areaCode, setAreaCode] = useState('86');
  const [chain, setChain] = useState('');
  const [memo, setMemo] = useState('');
  const [chains, setChains] = useState<CurrencyChain[]>([]);
  const [chainLoading, setChainLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { loadFunding(); }, [loadFunding]);

  useEffect(() => {
    if (!activeCred || mode !== 'chain' || !ccy) { setChains([]); return; }
    let cancelled = false;
    setChainLoading(true);
    privGet<CurrencyChain>(activeCred, '/api/v5/asset/currencies', { ccy }).then((rows) => {
      if (cancelled) return;
      const wd = rows.filter((r) => r.canWd);
      setChains(wd);
      if (wd.length && !wd.some((w) => w.chain === chain)) setChain(wd[0].chain);
    }).catch((e) => { if (!cancelled) notify('error', '获取币种链信息失败：' + (e instanceof Error ? e.message : '')); })
      .finally(() => { if (!cancelled) setChainLoading(false); });
    return () => { cancelled = true; };
  }, [ccy, mode, activeCred?.apiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const addrTrim = toAddr.trim();
  // Auto-detection: pure digits -> UID (toAddrType '2', NO areaCode); contains @ -> email (toAddrType '1'); otherwise phone with areaCode
  const effectiveKind: 'uid' | 'email' | 'phone' = recvKind === 'auto'
    ? (addrTrim.includes('@') ? 'email' : /^\d{6,20}$/.test(addrTrim) ? 'uid' : 'phone')
    : (recvKind === 'uid' ? 'uid' : recvKind === 'email' ? 'email' : 'phone');

  const selectedChainInfo = chains.find((c) => c.chain === chain);
  const fundAvail = Number(funding.find((f) => f.ccy === ccy)?.availBal || 0);

  const scanQrFromImage = async (file: File) => {
    try {
      const BarcodeDetectorCls = (window as any).BarcodeDetector;
      if (!BarcodeDetectorCls) {
        notify('info', '当前浏览器不支持图片二维码识别，请直接粘贴地址或使用地址簿');
        return;
      }
      const bmp = await createImageBitmap(file);
      const detector = new BarcodeDetectorCls({ formats: ['qr_code'] });
      const codes = await detector.detect(bmp);
      if (codes && codes[0]?.rawValue) {
        setToAddr(String(codes[0].rawValue));
        notify('success', '已从二维码识别出地址');
      } else {
        notify('error', '图片中未识别到二维码');
      }
    } catch {
      notify('error', '二维码解析失败，请手动粘贴地址');
    }
  };

  const submit = async () => {
    if (!activeCred) return;
    const a = Number(amt);
    if (!a || a <= 0) return notify('error', '请输入有效提币/转币数量');
    if (!addrTrim) return notify('error', '请填写接收方 UID / 邮箱 / 手机号 / 链上地址');

    const body: Record<string, unknown> = { ccy, amt: String(a) };
    let targetDesc = '';
    if (mode === 'internal') {
      body.dest = '3';
      body.toAddr = addrTrim;
      if (effectiveKind === 'uid') {
        if (!/^\d+$/.test(addrTrim)) return notify('error', 'UID 接收方必须为纯数字，请检查输入');
        body.toAddrType = '2'; // Critical fix: UID must specify '2', never send areaCode
        targetDesc = `OKX 内部 UID：${addrTrim}`;
      } else if (effectiveKind === 'email') {
        if (!addrTrim.includes('@')) return notify('error', '邮箱格式不正确（需包含 @）');
        body.toAddrType = '1';
        targetDesc = `OKX 邮箱账户：${addrTrim}`;
      } else {
        const cleanPhone = addrTrim.replace(/^\+/, '').replace(/^0+/, '');
        if (!/^\d+$/.test(cleanPhone)) return notify('error', '手机号需为纯数字（不含空格/横线），并选择正确区号');
        body.toAddr = cleanPhone;
        body.toAddrType = '1';
        body.areaCode = areaCode.replace(/^\+/, ''); // areaCode without '+'
        targetDesc = `OKX 手机号账户：+${body.areaCode} ${cleanPhone}`;
      }
    } else {
      body.dest = '4';
      if (!chain) return notify('error', '请选择提币链');
      body.toAddr = addrTrim;
      body.chain = chain;
      if (memo.trim()) body.tag = memo.trim();
      targetDesc = `链上地址（${chain}）：${addrTrim.slice(0, 12)}…${addrTrim.slice(-6)}`;
    }

    const ok = await confirmAction({
      title: mode === 'internal' ? '确认转币给 OKX 账户' : '确认链上提币',
      lines: [
        ['提币方式', mode === 'internal' ? '内部转账（免手续费，通常实时到账）' : `链上提币（网络 ${chain}）`],
        ['币种与数量', `${a} ${ccy}`],
        ['接收方', targetDesc],
        ...(mode === 'internal' && effectiveKind === 'phone' ? ([['电话区号 areaCode', String(body.areaCode)]] as Array<[string, string]>) : []),
        ...(memo ? ([['Memo / Tag', memo]] as Array<[string, string]>) : []),
      ],
      confirmText: mode === 'internal' ? '确认转币' : '确认提币',
      riskCheckbox: '我已核对币种、网络与接收方地址/账号完全正确，区块链提币错误不可追回',
    });
    if (!ok) return;

    setBusy(true);
    try {
      await privPost(activeCred, '/api/v5/asset/withdrawal', body);
      notify('success', '提币/转币请求已提交成功（可在 OKX 提币记录或本页账单中查看状态）');
      setAmt('');
      refreshAccount(true);
      loadFunding();
    } catch (e) {
      // Inputs preserved on error; show exact OKX reason
      notify('error', e instanceof Error ? e.message : '提币失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel card-pad" style={{ maxWidth: 680 }}>
      <div className="seg mb16" style={{ width: '100%', display: 'flex' }}>
        <button className={`seg-btn grow ${mode === 'internal' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setMode('internal')}>转给 OKX 账户</button>
        <button className={`seg-btn grow ${mode === 'chain' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setMode('chain')}>链上提币</button>
      </div>

      <div className="hint mb12" style={{ background: 'var(--bg-panel-2)', padding: '9px 12px', borderRadius: 5, border: '1px solid var(--line)' }}>
        提币/内部转币需要在 OKX 后台为该 API Key 开启「提币」权限、绑定 IP 白名单（服务器 IP <strong>187.53.92.63</strong>），并在 OKX「地址管理」中添加地址白名单。API 提币通常还需完成 OKX 邮箱/手机验证绑定流程。
      </div>

      <div className="flex gap12 wrap mb12">
        <div className="grow" style={{ minWidth: 160 }}>
          <div className="field-label">币种</div>
          <div className="input-wrap"><input className="input" value={ccy} onChange={(e) => setCcy(e.target.value.toUpperCase())} list="wd-ccys" /><datalist id="wd-ccys">{['USDT', 'USDC', 'BTC', 'ETH', 'SOL'].map((c) => <option key={c} value={c} />)}</datalist></div>
        </div>
        <div className="grow" style={{ minWidth: 180 }}>
          <div className="field-label">数量</div>
          <div className="input-wrap"><input className="input num" type="number" step="any" placeholder={`资金账户可用 ${fmtQty(fundAvail, 8)}`} value={amt} onChange={(e) => setAmt(e.target.value)} /><span className="input-suffix">{ccy}</span></div>
        </div>
      </div>

      {mode === 'internal' ? (
        <>
          <div className="field-label">接收方类型（自动识别推荐）</div>
          <div className="seg mb8 wrap">
            {([['auto', '自动识别'], ['uid', 'UID'], ['email', '邮箱'], ['phone', '手机号']] as Array<[RecvKind, string]>).map(([k, label]) => (
              <button key={k} className={`seg-btn ${recvKind === k ? 'active' : ''}`} onClick={() => setRecvKind(k)}>{label}</button>
            ))}
          </div>
          <div className="field-label">接收方 {recvKind === 'uid' || (recvKind === 'auto' && effectiveKind === 'uid') ? 'OKX UID（纯数字，如 123456789）' : recvKind === 'email' ? '绑定 OKX 的邮箱' : '绑定 OKX 的手机号 / UID'}</div>
          <div className="input-wrap mb8">
            {effectiveKind === 'phone' && (
              <select className="select" style={{ width: 105, border: 'none', borderRight: '1px solid var(--line-strong)', borderRadius: 0 }} value={areaCode} onChange={(e) => setAreaCode(e.target.value)}>
                {['86', '852', '853', '886', '65', '1', '44', '61', '81', '82', '49', '33'].map((ac) => <option key={ac} value={ac}>+{ac}</option>)}
              </select>
            )}
            <input className="input num" placeholder={effectiveKind === 'uid' ? '输入纯数字 UID（不发送 areaCode）' : effectiveKind === 'email' ? 'name@example.com' : '手机号（纯数字）'} value={toAddr} onChange={(e) => setToAddr(e.target.value)} />
          </div>
          <div className="hint mb16">
            参数预览：dest=<strong>3</strong>（内部） · toAddrType=<strong>{bodyPreviewType(effectiveKind)}</strong> {effectiveKind === 'uid' ? '（UID 模式省略 areaCode，避免触发手机号校验 50014）' : effectiveKind === 'phone' ? ` · areaCode=<strong>${areaCode}</strong>` : '（邮箱无需区号）'}
          </div>
        </>
      ) : (
        <>
          <div className="field-label">提币链网络 {chainLoading && <span className="txt-3">（加载链信息中…）</span>}</div>
          <div className="flex gap8 mb12">
            <select className="select" value={chain} onChange={(e) => setChain(e.target.value)}>
              {chains.length === 0 && <option value={chain || 'USDT-TRC20'}>{chain || '请先输入币种'}</option>}
              {chains.map((c) => <option key={c.chain} value={c.chain}>{c.chain}{c.minFee ? `（手续费 ${c.minFee}）` : ''}{c.minWd ? ` · 最小 ${c.minWd}` : ''}</option>)}
            </select>
          </div>
          {selectedChainInfo && <div className="hint mb12">网络手续费约 {selectedChainInfo.minFee || '--'} {ccy} · 最小提币量 {selectedChainInfo.minWd || '--'} {ccy}</div>}
          <div className="field-label">链上接收地址</div>
          <div className="input-wrap mb8">
            <input className="input mono" placeholder="粘贴地址或上传二维码图片识别" value={toAddr} onChange={(e) => setToAddr(e.target.value)} />
            <button className="btn btn-sm btn-ghost" title="从本地二维码图片识别地址" onClick={() => fileRef.current?.click()}><Upload size={14} /> 识别二维码</button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) scanQrFromImage(f); e.target.value = ''; }} />
          <div className="mt8 mb16">
            <div className="field-label">Memo / Tag（部分链必填，如 XRP/XLM；大多数链留空）</div>
            <div className="input-wrap"><input className="input" placeholder="留空则不传 tag" value={memo} onChange={(e) => setMemo(e.target.value)} /></div>
          </div>
        </>
      )}

      <button className="btn btn-primary btn-lg" disabled={busy} onClick={submit}>→ {busy ? '提交中…' : mode === 'internal' ? '确认转币' : '确认链上提币'}</button>
    </div>
  );
}

function bodyPreviewType(kind: 'uid' | 'email' | 'phone') {
  return kind === 'uid' ? '2 (UID)' : '1 (邮箱/手机号)';
}

function DepositTab() {
  const { activeCred, instruments, notify } = useApp();
  const [ccy, setCcy] = useState('USDT');
  const [chains, setChains] = useState<CurrencyChain[]>([]);
  const [chain, setChain] = useState('');
  const [addr, setAddr] = useState('');
  const [tag, setTag] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const commonCcys = useMemo(() => ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'BNB'], []);

  useEffect(() => {
    if (!activeCred || !ccy) return;
    let cancelled = false;
    privGet<CurrencyChain>(activeCred, '/api/v5/asset/currencies', { ccy }).then((rows) => {
      if (cancelled) return;
      const dep = rows.filter((r) => r.canDep);
      setChains(dep);
      if (dep.length) setChain(dep[0].chain);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [ccy, activeCred?.apiKey]);

  useEffect(() => {
    if (!activeCred || !chain || !ccy) return;
    let cancelled = false;
    setLoading(true);
    setQrUrl('');
    privGet<any>(activeCred, '/api/v5/asset/deposit-address', { ccy, chain }).then(async (rows) => {
      if (cancelled || !rows[0]) return;
      const a = String(rows[0].addr || '');
      setAddr(a);
      setTag(String(rows[0].tag || rows[0].memo || ''));
      if (a) {
        const url = await QRCode.toDataURL(a, { margin: 2, width: 220, color: { dark: '#000000', light: '#ffffff' } });
        if (!cancelled) setQrUrl(url);
      }
    }).catch((e) => notify('error', '获取充币地址失败：' + (e instanceof Error ? e.message : '')))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [ccy, chain, activeCred?.apiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async (s: string) => {
    try { await navigator.clipboard.writeText(s); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { notify('info', '复制失败，请手动选中复制'); }
  };

  return (
    <div className="panel card-pad" style={{ maxWidth: 620 }}>
      <div className="field-label">收款币种</div>
      <div className="input-wrap mb12">
        <input className="input" value={ccy} onChange={(e) => setCcy(e.target.value.toUpperCase())} list="dep-ccys" />
        <datalist id="dep-ccys">{commonCcys.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="field-label">充币链网络（务必与付款方网络一致）</div>
      <select className="select mb16" value={chain} onChange={(e) => setChain(e.target.value)}>
        {chains.map((c) => <option key={c.chain} value={c.chain}>{c.chain}</option>)}
      </select>

      {loading ? <div className="state-box">正在向 OKX 获取充币地址…</div> : addr ? (
        <div className="flex" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 12, padding: 10 }}>
          {qrUrl && <div style={{ background: '#fff', padding: 10, borderRadius: 8, border: '1px solid var(--line)' }}><img src={qrUrl} width={220} height={220} alt="充币二维码" /></div>}
          <div className="muted" style={{ fontSize: 12 }}><QrCode size={14} style={{ verticalAlign: -3, marginRight: 4 }} />纯本地生成黑白二维码，不向第三方泄露地址</div>
          <div className="input-wrap" style={{ width: '100%' }}><input className="input mono" readOnly value={addr} onFocus={(e) => e.target.select()} /><button className="btn btn-sm" onClick={() => copy(addr)}>{copied ? <Check size={14} /> : <Copy size={14} />} 复制</button></div>
          {tag && <div className="input-wrap" style={{ width: '100%' }}><span className="input-suffix">Memo/Tag</span><input className="input mono" readOnly value={tag} /><button className="btn btn-sm" onClick={() => copy(tag)}>复制</button></div>}
        </div>
      ) : <div className="state-box">当前币种/链暂无可用的 API 充币地址（部分币种需在 OKX App/网页手动生成一次地址）</div>}
    </div>
  );
}

function BorrowTab() {
  const { activeCred, notify, confirmAction } = useApp();
  const [side, setSide] = useState<'borrow' | 'repay'>('borrow');
  const [ccy, setCcy] = useState('USDT');
  const [amt, setAmt] = useState('');
  const [mgnMode, setMgnMode] = useState<'cross' | 'isolated'>('cross');
  const [instId, setInstId] = useState('');
  const [limits, setLimits] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const loadInfo = async () => {
    if (!activeCred) return;
    try {
      const l = await privGet<any>(activeCred, '/api/v5/account/interest-limits', { type: 'public' });
      setLimits(Array.isArray(l) ? l : []);
    } catch { try { const l2 = await privGet<any>(activeCred, '/api/v5/account/interest-limits'); setLimits(l2); } catch { setLimits([]); } }
    privGet<any>(activeCred, '/api/v5/account/borrow-repay-history').then(setHistory).catch(() => setHistory([]));
  };
  useEffect(() => { loadInfo(); }, [activeCred?.apiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!activeCred) return;
    const a = Number(amt);
    if (!a || a <= 0) return notify('error', '请输入有效数量');
    const ok = await confirmAction({
      title: side === 'borrow' ? '确认借币' : '确认还币',
      lines: [['操作', side === 'borrow' ? '借币（杠杆负债会增加）' : '还币（从账户余额扣除归还负债）'], ['币种', ccy], ['数量', String(a)], ['保证金模式', mgnMode === 'cross' ? '全仓' : '逐仓'], ...(instId ? ([['关联合约/交易对', instId]] as Array<[string, string]>) : [])],
      confirmText: side === 'borrow' ? '确认借币' : '确认还币',
      riskCheckbox: side === 'borrow' ? '借币会产生利息与杠杆风险，我已确认' : undefined,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await privPost(activeCred, '/api/v5/account/spot-borrow-repay', { ccy, side, amt: String(a), mgnMode, ...(instId ? { instId } : {}) });
      notify('success', side === 'borrow' ? '借币成功' : '还币成功');
      setAmt('');
      loadInfo();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '操作失败');
    } finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
      <div className="panel card-pad">
        <div className="seg mb12" style={{ width: '100%', display: 'flex' }}>
          <button className={`seg-btn grow ${side === 'borrow' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setSide('borrow')}>借币</button>
          <button className={`seg-btn grow ${side === 'repay' ? 'active' : ''}`} style={{ textAlign: 'center' }} onClick={() => setSide('repay')}>还币</button>
        </div>
        <div className="field-label">币种</div>
        <div className="input-wrap mb12"><input className="input" value={ccy} onChange={(e) => setCcy(e.target.value.toUpperCase())} /></div>
        <div className="field-label">数量</div>
        <div className="input-wrap mb12"><input className="input num" type="number" step="any" value={amt} onChange={(e) => setAmt(e.target.value)} /></div>
        <div className="field-label">保证金模式</div>
        <select className="select mb12" value={mgnMode} onChange={(e) => setMgnMode(e.target.value as any)}><option value="cross">全仓杠杆 (cross)</option><option value="isolated">逐仓杠杆 (isolated)</option></select>
        {mgnMode === 'isolated' && <><div className="field-label">逐仓杠杆交易对 instId</div><div className="input-wrap mb12"><input className="input" placeholder="如 BTC-USDT" value={instId} onChange={(e) => setInstId(e.target.value.toUpperCase())} /></div></>}
        <button className="btn btn-primary btn-lg" disabled={busy} onClick={submit}>{busy ? '提交中…' : side === 'borrow' ? '确认借币' : '确认还币'}</button>
      </div>

      <div className="panel">
        <div className="between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}><strong>近期借还记录</strong><button className="btn btn-xs" onClick={loadInfo}>刷新</button></div>
        {history.length === 0 ? <div className="state-box">暂无借还记录</div> : (
          <div className="table-wrap"><table className="table" style={{ minWidth: 380 }}>
            <thead><tr><th>时间/币种</th><th>方向</th><th>数量</th></tr></thead>
            <tbody>{history.slice(0, 20).map((h, i) => (
              <tr key={i}><td><div className="num-strong">{h.ccy || '--'}</div><div className="muted" style={{ fontSize: 11 }}>{timeStr(Number(h.ts || h.createdTime || 0))}</div></td><td>{h.side === 'borrow' ? '借币' : h.side === 'repay' ? '还币' : h.side || '--'}</td><td className="num">{h.amt || '--'}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

function BillsTab() {
  const { activeCred } = useApp();
  const [sub, setSub] = useState<'bills' | 'dep' | 'wd'>('bills');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const load = async (after?: string, pushStack = false) => {
    if (!activeCred) return;
    setLoading(true);
    try {
      if (sub === 'bills') {
        const data = await privGet<any>(activeCred, '/api/v5/account/bills', { limit: '50', after });
        setRows(data);
        const lastId = data.length ? String(data[data.length - 1].billId) : null;
        setNextCursor(data.length >= 50 ? lastId : null);
        if (pushStack && after) setCursorStack((s) => [...s, after]);
      } else if (sub === 'dep') {
        setRows(await privGet<any>(activeCred, '/api/v5/asset/deposits', { limit: '50' }));
      } else {
        setRows(await privGet<any>(activeCred, '/api/v5/asset/withdrawal-history', { limit: '50' }));
      }
    } catch { setRows([]); }
    finally { setLoading(false); }
  };

  useEffect(() => { setCursorStack([]); setNextCursor(null); load(); }, [sub, activeCred?.apiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const goPrev = async () => {
    const prevStack = [...cursorStack];
    prevStack.pop();
    const targetAfter = prevStack.length ? prevStack[prevStack.length - 1] : undefined;
    setCursorStack(prevStack);
    setLoading(true);
    try {
      const data = await privGet<any>(activeCred!, '/api/v5/account/bills', { limit: '50', after: targetAfter });
      setRows(data);
      setNextCursor(data.length >= 50 && data.length ? String(data[data.length - 1].billId) : null);
    } finally { setLoading(false); }
  };

  return (
    <div className="panel">
      <div className="between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
        <div className="seg">
          <button className={`seg-btn ${sub === 'bills' ? 'active' : ''}`} onClick={() => setSub('bills')}>账户账单</button>
          <button className={`seg-btn ${sub === 'dep' ? 'active' : ''}`} onClick={() => setSub('dep')}>充币记录</button>
          <button className={`seg-btn ${sub === 'wd' ? 'active' : ''}`} onClick={() => setSub('wd')}>提币/转币记录</button>
        </div>
        <div className="flex gap6">
          {sub === 'bills' && cursorStack.length > 0 && <button className="btn btn-xs" onClick={goPrev}>← 上一页</button>}
          {sub === 'bills' && nextCursor && <button className="btn btn-xs" onClick={() => load(nextCursor, true)}>下一页 →</button>}
          <button className="btn btn-xs" onClick={() => load()}>刷新</button>
        </div>
      </div>
      {loading ? <div className="state-box">加载中…</div> : rows.length === 0 ? <div className="state-box">暂无记录</div> : (
        <div className="table-wrap"><table className="table" style={{ minWidth: 720 }}>
          <thead>
            {sub === 'bills' ? <tr><th>时间</th><th>交易对 / 业务类型</th><th>币种</th><th>变动金额</th><th>变动后余额</th><th>手续费</th></tr> : <tr><th>时间 / 币种</th><th>金额 / 链</th><th>状态</th><th>TxID / 地址</th></tr>}
          </thead>
          <tbody>
            {sub === 'bills' ? rows.map((r, i) => (
              <tr key={r.billId || i}>
                <td className="muted">{timeStr(Number(r.ts))}</td>
                <td><div className="num-strong">{r.instId || '--'}</div><div className="muted" style={{ fontSize: 11 }}>type {r.type}{r.subType ? ` / ${r.subType}` : ''}</div></td>
                <td className="num-strong">{r.ccy}</td>
                <td className="num-strong">{Number(r.balChg) >= 0 ? '+' : ''}{fmtQty(r.balChg, 8)}</td>
                <td className="num">{fmtQty(r.bal, 8)}</td>
                <td className="num">{r.fee || '--'}</td>
              </tr>
            )) : rows.map((r, i) => (
              <tr key={r.wdId || r.depId || i}>
                <td><div className="num-strong">{r.ccy}</div><div className="muted" style={{ fontSize: 11 }}>{timeStr(Number(r.ts || r.cTime || 0))}</div></td>
                <td><div className="num">{fmtQty(r.amt, 8)}</div><div className="muted" style={{ fontSize: 11 }}>{r.chain}</div></td>
                <td><span className="tag tag-muted">{r.state === '2' || r.state === 'G' ? '成功/到账' : r.state}</span></td>
                <td className="num" style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.txId || r.toAddr || '--'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

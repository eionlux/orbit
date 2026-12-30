import React, { useState } from 'react';
import { Shield, Eye, EyeOff, Plus, Trash2, CheckCircle2, Lock, Unlock, Wifi, KeyRound } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { privGet } from '../lib/okxClient';
import { ApiCredential } from '../types';

export function SettingsPage() {
  const {
    profiles, unlocked, activeProfileId, activeCred, saveProfile, removeProfile, setActiveProfile,
    unlockVault, lockVault, autoLockMinutes, setAutoLockMinutes, theme, toggleTheme, notify, confirmAction, navigate,
  } = useApp();

  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [demoTrading, setDemoTrading] = useState(false);
  const [masterPw, setMasterPw] = useState('');
  const [masterPw2, setMasterPw2] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [showMaster, setShowMaster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const [unlockPw, setUnlockPw] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [netTestMsg, setNetTestMsg] = useState<string | null>(null);

  const lockedProfiles = profiles.filter((p) => !unlocked[p.id]);
  const unlockedProfiles = profiles.filter((p) => Boolean(unlocked[p.id]));

  const doUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockBusy(true);
    setUnlockErr(null);
    try {
      const n = await unlockVault(unlockPw);
      notify('success', `保险库解锁成功，共解锁 ${n} 个账户`);
      setUnlockPw('');
    } catch (e) {
      setUnlockErr(e instanceof Error ? e.message : '解锁失败');
    } finally {
      setUnlockBusy(false);
    }
  };

  const verifyKey = async () => {
    if (!apiKey || !secret || !passphrase) return notify('error', '请先填写 ApiKey、Secret、Passphrase');
    setVerifying(true);
    setVerifyMsg(null);
    const tmp: ApiCredential = { label: label || '测试', apiKey: apiKey.trim(), secret: secret.trim(), passphrase, demoTrading };
    try {
      const t0 = performance.now();
      const cfg = await privGet<any>(tmp, '/api/v5/account/config');
      const ms = Math.round(performance.now() - t0);
      setVerifyMsg(`验证通过（耗时 ${ms}ms）· UID ${cfg[0]?.uid || '--'} · 账户模式 acctLv=${cfg[0]?.acctLv || '--'}（${acctLvLabel(cfg[0]?.acctLv)}）· posMode=${cfg[0]?.posMode === 'long_short_mode' ? '双向持仓' : '单向持仓'}`);
    } catch (e) {
      setVerifyMsg('验证失败：' + (e instanceof Error ? e.message : '未知错误'));
    } finally {
      setVerifying(false);
    }
  };

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (masterPw !== masterPw2) return notify('error', '两次输入的加密主密码不一致');
    if (masterPw.length < 4) return notify('error', '主密码至少 4 位（建议 8 位以上强密码）');
    setSaving(true);
    try {
      await saveProfile({ label, apiKey, secret, passphrase, demoTrading }, masterPw);
      setApiKey(''); setSecret(''); setPassphrase(''); setMasterPw(''); setMasterPw2(''); setLabel(''); setVerifyMsg(null);
      notify('success', 'API 已加密保存并切换为当前账户');
      navigate('trade');
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const testNetwork = async () => {
    const t0 = performance.now();
    try {
      const r = await fetch(`/api/v5/public/time?_t=${Date.now()}`);
      const j = await r.json();
      const ms = Math.round(performance.now() - t0);
      const ts = Number(j.data?.[0]?.ts || 0);
      setNetTestMsg(`连接正常 · 往返 ${ms}ms · 服务器与 OKX 时间偏差 ${Date.now() - ts}ms（签名窗口内正常）`);
    } catch (e) {
      setNetTestMsg('网络测试失败：' + (e instanceof Error ? e.message : ''));
    }
  };

  return (
    <div className="page-wrap" style={{ maxWidth: 1180 }}>
      <div className="between wrap mb16">
        <div><h1 className="page-title">设置与 API 保险库</h1><div className="muted">本地 Web Crypto 加密存储，多账户切换，黑色/白色皮肤切换与网络诊断</div></div>
        <button className="btn" onClick={toggleTheme}>{theme === 'dark' ? '切换为纯白主题' : '切换为纯黑主题'}</button>
      </div>

      <div className="error-banner mb16" style={{ display: 'block' }}>
        <div className="flex gap6 mb4"><Shield size={16} /><strong>IP 白名单与密钥安全（务必阅读）</strong></div>
        <div className="hint">
          本网页通过服务器反向代理转发至 OKX，因此 OKX 看到的请求来源 IP 是服务器 IP：<strong className="mono num-strong">187.53.92.63</strong>（而非您家里的宽带 IP）。如果您的 OKX API Key 绑定了 IP 白名单，请务必将 <strong>187.53.92.63</strong> 加入白名单，否则会出现「IP 不在白名单」报错。<br />
          Secret 只在浏览器本地参与 HMAC-SHA256 签名，<strong>从不发送给服务器</strong>；nginx 默认访问日志也不会记录请求头和 POST body。明文密钥只在内存短暂存在，不落盘、不打印日志。
        </div>
      </div>

      {lockedProfiles.length > 0 && (
        <div className="panel card-pad mb16" style={{ borderColor: 'var(--line-strong)' }}>
          <div className="flex gap6 mb8"><Lock size={16} /><strong>保险库当前处于锁定状态（{lockedProfiles.length} 个账户已锁定）</strong></div>
          <form onSubmit={doUnlock} className="flex gap8 wrap mt12">
            <input className="input" style={{ maxWidth: 300 }} type="password" placeholder="输入加密主密码一键解锁" value={unlockPw} onChange={(e) => setUnlockPw(e.target.value)} />
            <button className="btn btn-primary" disabled={unlockBusy || !unlockPw}>{unlockBusy ? '解密中…' : <><Unlock size={13} /> 解锁保险库</>}</button>
          </form>
          {unlockErr && <div className="mt8 hint" style={{ color: 'var(--text-1)', fontWeight: 600 }}>{unlockErr}</div>}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 16 }}>
        {/* Saved profiles */}
        <div className="panel">
          <div className="between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
            <div className="flex gap6"><KeyRound size={16} /><strong>已保存的 API 账户（{profiles.length}）</strong></div>
            {unlockedProfiles.length > 0 && <button className="btn btn-xs" onClick={lockVault}>立即锁定全部</button>}
          </div>
          {profiles.length === 0 ? (
            <div className="state-box">尚未绑定 API 账户，请在右侧添加 OKX API Key</div>
          ) : (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {profiles.map((p) => {
                const isUnlocked = Boolean(unlocked[p.id]);
                const isActive = activeProfileId === p.id;
                return (
                  <div key={p.id} className="panel" style={{ padding: 12, background: isActive ? 'var(--bg-panel-2)' : 'var(--bg-panel)', borderColor: isActive ? 'var(--text-2)' : 'var(--line)' }}>
                    <div className="between mb8">
                      <div className="flex gap6 wrap">
                        <strong>{p.label}</strong>
                        {p.demoTrading && <span className="tag tag-outline">模拟盘</span>}
                        {isActive && <span className="tag tag-solid">当前账户</span>}
                      </div>
                      <span className={`tag ${isUnlocked ? 'tag-solid' : 'tag-muted'}`}>{isUnlocked ? '已解锁' : '锁定中'}</span>
                    </div>
                    <div className="muted mb8 mono">ApiKey：{p.keyHint}</div>
                    <div className="flex gap6 wrap">
                      {isUnlocked ? (
                        <button className="btn btn-xs" disabled={isActive} onClick={() => { setActiveProfile(p.id); notify('info', `已切换为账户：${p.label}`); }}>{isActive ? '当前使用中' : '切换使用'}</button>
                      ) : (
                        <button className="btn btn-xs" onClick={() => { window.dispatchEvent(new CustomEvent('orbit:open-unlock')); notify('info', `请使用加密该账户时的主密码解锁「${p.label}」`); }}>解锁此账户</button>
                      )}
                      <button className="btn btn-xs btn-ghost" onClick={async () => {
                        const ok = await confirmAction({ title: '删除本地加密的 API 账户', lines: [`将从当前浏览器 localStorage 删除「${p.label}」的密文，不影响 OKX 后台的 Key。`], confirmText: '删除', danger: true });
                        if (ok) removeProfile(p.id);
                      }}><Trash2 size={12} /> 删除</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add API form */}
        <div className="panel card-pad">
          <div className="flex gap6 mb12"><Plus size={16} /><strong>添加 / 覆盖 API 账户</strong></div>
          <form onSubmit={onSave}>
            <div className="field-label">账户备注名称（唯一，同名覆盖）</div>
            <input className="input mb12" placeholder="例如：主账户-实盘、子账户A" value={label} onChange={(e) => setLabel(e.target.value)} />

            <div className="field-label">OKX ApiKey</div>
            <input className="input mb12 mono" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />

            <div className="field-label">Secret</div>
            <div className="input-wrap mb12">
              <input className="input mono" type={showSecret ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowSecret(!showSecret)}>{showSecret ? <EyeOff size={14} /> : <Eye size={14} />}</button>
            </div>

            <div className="field-label">Passphrase（API 密码短语）</div>
            <input className="input mb12" type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />

            <label className="flex gap6 mb12" style={{ cursor: 'pointer', fontSize: 12.5 }}>
              <input type="checkbox" checked={demoTrading} onChange={(e) => setDemoTrading(e.target.checked)} style={{ accentColor: 'var(--text-1)' }} />
              <span>这是「模拟交易」API Key（请求会携带 x-simulated-trading: 1，勿与实盘 Key 混用）</span>
            </label>

            <div className="field-label">本地加密主密码（至少 4 位）</div>
            <div className="input-wrap mb8">
              <input className="input" type={showMaster ? 'text' : 'password'} autoComplete="new-password" value={masterPw} onChange={(e) => setMasterPw(e.target.value)} placeholder="设置解锁主密码（浏览器刷新后需输入此密码解锁）" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowMaster(!showMaster)}>{showMaster ? <EyeOff size={14} /> : <Eye size={14} />}</button>
            </div>
            <div className="input-wrap mb8"><input className="input" type="password" autoComplete="new-password" placeholder="再次输入主密码确认" value={masterPw2} onChange={(e) => setMasterPw2(e.target.value)} /></div>
            <div className="muted mb12" style={{ fontSize: 11 }}>提示：已有账户与新增账户使用<strong>相同的主密码</strong>，解锁时可一次性解锁全部账户。</div>

            {verifyMsg && <div className={`mb12 panel`} style={{ padding: '8px 10px', fontSize: 12, lineHeight: 1.5, background: 'var(--bg-panel-2)' }}>{verifyMsg}</div>}

            <div className="flex gap8">
              <button type="button" className="btn" disabled={verifying} onClick={verifyKey}><Wifi size={14} /> {verifying ? '验证中…' : '先验证密钥有效性'}</button>
              <button type="submit" className="btn btn-primary grow" disabled={saving}>{saving ? '加密保存中…' : '加密保存并使用'}</button>
            </div>
          </form>
        </div>
      </div>

      {/* General settings */}
      <div className="panel card-pad mt16">
        <div className="between wrap gap12">
          <div>
            <strong>自动锁定与连接诊断</strong>
            <div className="hint mt4">无操作达到设定时长后自动清空内存中的明文密钥（刷新页面同样立即清空）。</div>
          </div>
          <div className="flex gap8 wrap">
            <select className="select" style={{ width: 'auto' }} value={autoLockMinutes} onChange={(e) => setAutoLockMinutes(Number(e.target.value))}>
              <option value={5}>5 分钟无操作自动锁定</option>
              <option value={15}>15 分钟无操作自动锁定</option>
              <option value={30}>30 分钟无操作自动锁定</option>
              <option value={60}>60 分钟无操作自动锁定</option>
              <option value={0}>永不自动锁定（不推荐）</option>
            </select>
            <button className="btn" onClick={testNetwork}><Wifi size={14} /> 测试与 OKX 网络连通</button>
          </div>
        </div>
        {netTestMsg && <div className="mt12 hint"><CheckCircle2 size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{netTestMsg}</div>}
        <div className="mt12 muted" style={{ fontSize: 11.5 }}>
          当前账户模式说明：acctLv 1 = 简单交易（仅支持现货，不支持永续）；2 = 单币种保证金；3 = 多币种保证金；4 = 组合保证金。下单时方向禁用原因会自动展示在下单面板上方。
        </div>
      </div>
    </div>
  );
}

function acctLvLabel(lv?: string) {
  switch (String(lv)) {
    case '1': return '简单/现货模式';
    case '2': return '单币种保证金';
    case '3': return '多币种保证金';
    case '4': return '组合保证金';
    default: return '未知';
  }
}

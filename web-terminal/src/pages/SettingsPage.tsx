import React, { useState } from 'react';
import { Shield, Eye, EyeOff, Plus, Trash2, CheckCircle2, Wifi, KeyRound } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { privGet } from '../lib/okxClient';
import { isDeviceProfile } from '../lib/crypto';
import { ApiCredential } from '../types';

export function SettingsPage() {
  const {
    profiles, activeProfileId, activeCred, saveProfile, removeProfile, setActiveProfile,
    legacyLockedCount, migrateLegacyProfiles, theme, toggleTheme, notify, confirmAction, navigate,
  } = useApp();

  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [demoTrading, setDemoTrading] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const [legacyPw, setLegacyPw] = useState('');
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);
  const [netTestMsg, setNetTestMsg] = useState<string | null>(null);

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
    setSaving(true);
    try {
      await saveProfile({ label, apiKey, secret, passphrase, demoTrading });
      setApiKey(''); setSecret(''); setPassphrase(''); setLabel(''); setVerifyMsg(null);
      notify('success', 'API 已加密保存并立即启用（无需解锁密码）');
      navigate('trade');
    } catch (e) {
      notify('error', e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const onMigrateLegacy = async (e: React.FormEvent) => {
    e.preventDefault();
    setLegacyBusy(true);
    setLegacyErr(null);
    try {
      const n = await migrateLegacyProfiles(legacyPw);
      setLegacyPw('');
      notify('success', `已将 ${n} 个旧格式账户转为自动加载，以后不再需要主密码`);
    } catch (e) {
      setLegacyErr(e instanceof Error ? e.message : '迁移失败');
    } finally {
      setLegacyBusy(false);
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
        <div><h1 className="page-title">API 账户与设置</h1><div className="muted">添加后自动启用，刷新或重开浏览器不再要求解锁密码 · 支持多账户切换与黑白皮肤</div></div>
        <button className="btn" onClick={toggleTheme}>{theme === 'dark' ? '切换白色皮肤' : '切换黑色皮肤'}</button>
      </div>

      <div className="error-banner mb16" style={{ display: 'block' }}>
        <div className="flex gap6 mb4"><Shield size={16} /><strong>IP 白名单与密钥安全（务必阅读）</strong></div>
        <div className="hint">
          本网页通过服务器反向代理转发至 OKX，因此 OKX 看到的请求来源 IP 是服务器 IP：<strong className="mono num-strong">187.53.92.63</strong>（而非您家里的宽带 IP）。如果您的 OKX API Key 绑定了 IP 白名单，请务必将 <strong>187.53.92.63</strong> 加入白名单。<br />
          Secret 只在浏览器本地参与 HMAC-SHA256 签名，<strong>从不发送给服务器存储</strong>；本地以设备密钥 AES-256 加密保存密文，配合网站超级管理员登录门禁保护访问。
        </div>
      </div>

      {legacyLockedCount > 0 && (
        <div className="panel card-pad mb16" style={{ borderColor: 'var(--line-strong)' }}>
          <strong>检测到 {legacyLockedCount} 个旧版主密码加密的账户（仅需迁移这一次）</strong>
          <div className="hint mt4 mb8">新版本已取消主密码解锁。输入一次当时的旧主密码，将它们转换为免密自动加载格式；之后永远不会再要求输入该密码。旧账户较多时不影响添加新账户。</div>
          <form onSubmit={onMigrateLegacy} className="flex gap8 wrap mt8">
            <input className="input" style={{ maxWidth: 300 }} type="password" autoComplete="off" placeholder="输入旧版加密主密码" value={legacyPw} onChange={(e) => setLegacyPw(e.target.value)} />
            <button className="btn btn-primary" disabled={legacyBusy || !legacyPw}>{legacyBusy ? '正在转换…' : '一次性迁移为免密账户'}</button>
          </form>
          {legacyErr && <div className="mt8 hint" style={{ fontWeight: 600 }}>{legacyErr}</div>}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 16 }}>
        {/* Saved profiles */}
        <div className="panel">
          <div className="between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
            <div className="flex gap6"><KeyRound size={16} /><strong>已保存的 API 账户（{profiles.length}）</strong></div>
            <span className="muted" style={{ fontSize: 11 }}>自动加载</span>
          </div>
          {profiles.length === 0 ? (
            <div className="state-box">尚未绑定 API 账户，请在右侧添加 OKX API Key</div>
          ) : (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {profiles.map((p) => {
                const isReady = isDeviceProfile(p);
                const isActive = activeProfileId === p.id && Boolean(activeCred);
                return (
                  <div key={p.id} className="panel" style={{ padding: 12, background: isActive ? 'var(--bg-panel-2)' : 'var(--bg-panel)', borderColor: isActive ? 'var(--text-2)' : 'var(--line)' }}>
                    <div className="between mb8">
                      <div className="flex gap6 wrap">
                        <strong>{p.label}</strong>
                        {p.demoTrading && <span className="tag tag-outline">模拟盘</span>}
                        {isActive && <span className="tag tag-solid">当前账户</span>}
                      </div>
                      <span className={`tag ${isReady ? 'tag-buy' : 'tag-muted'}`}>{isReady ? '已就绪' : '待迁移'}</span>
                    </div>
                    <div className="muted mb8 mono">ApiKey：{p.keyHint}</div>
                    <div className="flex gap6 wrap">
                      {isReady && (
                        <button className="btn btn-xs" disabled={isActive} onClick={() => { setActiveProfile(p.id); notify('info', `已切换为账户：${p.label}`); }}>{isActive ? '当前使用中' : '切换使用'}</button>
                      )}
                      <button className="btn btn-xs btn-ghost" onClick={async () => {
                        const ok = await confirmAction({ title: '删除本地保存的 API 账户', lines: [`将从当前浏览器 localStorage 删除「${p.label}」的密文，不影响 OKX 后台的 Key。`], confirmText: '删除', danger: true });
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

            <div className="muted mb12" style={{ fontSize: 11.5 }}>保存后立即自动启用，本地以设备密钥加密存储；刷新页面或重新打开浏览器后，只要网站处于登录状态就会直接生效，不再弹出解锁密码框。</div>

            {verifyMsg && <div className="mb12 panel" style={{ padding: '8px 10px', fontSize: 12, lineHeight: 1.5, background: 'var(--bg-panel-2)' }}>{verifyMsg}</div>}

            <div className="flex gap8">
              <button type="button" className="btn" disabled={verifying} onClick={verifyKey}><Wifi size={14} /> {verifying ? '验证中…' : '先验证密钥有效性'}</button>
              <button type="submit" className="btn btn-primary grow" disabled={saving}>{saving ? '保存中…' : '保存并立即使用'}</button>
            </div>
          </form>
        </div>
      </div>

      {/* General settings */}
      <div className="panel card-pad mt16">
        <div className="between wrap gap12">
          <div>
            <strong>会话保护与连接诊断</strong>
            <div className="hint mt4">点击右上角「退出登录」会注销服务器登录会话并立即清空内存中的所有 API 密钥。</div>
          </div>
          <button className="btn" onClick={testNetwork}><Wifi size={14} /> 测试与 OKX 网络连通</button>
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

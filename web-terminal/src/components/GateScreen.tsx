import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, ShieldCheck, Moon, Sun, User, KeyRound } from 'lucide-react';
import { useApp } from '../state/AppContext';

function fmtCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GateScreen() {
  const { theme, toggleTheme, gateUnlock } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const userRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    userRef.current?.focus();
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || cooldown > 0) return;
    if (!username.trim() || !password) {
      setError('请输入管理员账号和密码');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await gateUnlock(username.trim(), password);
    } catch (err) {
      const anyErr = err as Error & { retryAfter?: number };
      setError(anyErr.message || '登录失败');
      if (anyErr.retryAfter && anyErr.retryAfter > 0) setCooldown(anyErr.retryAfter);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gate-wrap">
      <button className="btn btn-ghost btn-sm gate-theme-btn" onClick={toggleTheme} title={theme === 'dark' ? '切换白色皮肤' : '切换黑色皮肤'}>
        {theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
        <span style={{ marginLeft: 4 }}>{theme === 'dark' ? '白色皮肤' : '黑色皮肤'}</span>
      </button>

      <div className="gate-card">
        <div className="flex gap8 mb8">
          <span className="brand-mark" />
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 0.4 }}>Orbit</div>
          </div>
          <span className="tag tag-muted" style={{ alignSelf: 'center' }}>超级管理员</span>
        </div>

        <h2 style={{ margin: '14px 0 6px', fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={18} /> 登录安全终端
        </h2>
        <div className="muted" style={{ lineHeight: 1.65, marginBottom: 18 }}>
          系统仅有一个超级管理员账号，不开放注册。登录成功后本设备 30 天内自动保持登录，无需重复输入。
        </div>

        <form onSubmit={submit} autoComplete="on">
          <div className="muted mb4" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
            <User size={12} /> 管理员账号
          </div>
          <div className="input-wrap mb12">
            <input
              ref={userRef}
              className="input login-input"
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              placeholder="输入账号"
              value={username}
              onChange={(e) => { setUsername(e.target.value); if (error && !cooldown) setError(null); }}
            />
          </div>

          <div className="muted mb4" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
            <KeyRound size={12} /> 管理员密码
          </div>
          <div className="input-wrap mb12">
            <input
              className="input login-input"
              type={showPass ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              maxLength={128}
              placeholder="输入密码"
              value={password}
              onChange={(e) => { setPassword(e.target.value); if (error && !cooldown) setError(null); }}
            />
            <button type="button" className="btn btn-ghost btn-sm" style={{ borderRadius: 0, padding: '0 12px' }} onClick={() => setShowPass((s) => !s)} tabIndex={-1} title={showPass ? '隐藏密码' : '显示密码'}>
              {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {error && (
            <div className="error-banner mb12" style={{ fontSize: 12, padding: '8px 10px', display: 'block' }}>
              {error}
              {cooldown > 0 && <div className="mt4 num-strong" style={{ fontSize: 13, color: 'var(--down)' }}>解锁冷却倒计时：{fmtCountdown(cooldown)}</div>}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            style={{ padding: '11px 16px', fontSize: 14 }}
            disabled={busy || cooldown > 0 || !username.trim() || !password}
          >
            {busy ? '正在向服务器验证…' : cooldown > 0 ? `已临时锁定（${fmtCountdown(cooldown)}）` : '登 录'}
          </button>
        </form>

        <div className="mt12 flex gap4 muted" style={{ fontSize: 11, lineHeight: 1.6, alignItems: 'flex-start' }}>
          <ShieldCheck size={13} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            密码经 60 万次 PBKDF2 哈希校验，服务器不保存明文；登录凭证为 HttpOnly 加密 Cookie。连续输错 5 次锁定当前 IP 15 分钟；锁定后同时清空内存中的 API 密钥。
          </span>
        </div>
      </div>
    </div>
  );
}

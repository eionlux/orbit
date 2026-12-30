import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, ShieldCheck, Moon, Sun, KeyRound } from 'lucide-react';
import { useApp } from '../state/AppContext';

function fmtCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GateScreen() {
  const { theme, toggleTheme, gateUnlock } = useApp();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || cooldown > 0) return;
    if (!/^\d{4,16}$/.test(pin)) {
      setError('请输入 4–16 位纯数字口令');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await gateUnlock(pin);
    } catch (err) {
      const anyErr = err as Error & { retryAfter?: number };
      setError(anyErr.message || '口令验证失败');
      if (anyErr.retryAfter && anyErr.retryAfter > 0) setCooldown(anyErr.retryAfter);
      setPin('');
      inputRef.current?.focus();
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
          <span className="tag tag-muted" style={{ alignSelf: 'center' }}>安全门禁</span>
        </div>

        <h2 style={{ margin: '14px 0 6px', fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
          <KeyRound size={18} /> 输入访问口令
        </h2>
        <div className="muted" style={{ lineHeight: 1.65, marginBottom: 18 }}>
          服务器数据已锁定。请输入数字口令，验证通过后服务器才会下发会话权限并开放行情与接口数据。
        </div>

        <form onSubmit={submit}>
          <div className="input-wrap mb12">
            <input
              ref={inputRef}
              className="input gate-input"
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={16}
              placeholder="••••••"
              value={pin}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '');
                setPin(v);
                if (error && !cooldown) setError(null);
              }}
            />
            <button type="button" className="btn btn-ghost btn-sm" style={{ borderRadius: 0, padding: '0 12px' }} onClick={() => setShowPin((s) => !s)} tabIndex={-1} title={showPin ? '隐藏口令' : '显示口令'}>
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {error && (
            <div className="error-banner mb12" style={{ fontSize: 12, padding: '8px 10px', display: 'block' }}>
              {error}
              {cooldown > 0 && <div className="mt4 num-strong" style={{ fontSize: 14, color: 'var(--down)' }}>剩余解锁冷却时间：{fmtCountdown(cooldown)}</div>}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            style={{ padding: '11px 16px', fontSize: 14 }}
            disabled={busy || cooldown > 0 || pin.length < 4}
          >
            {busy ? '正在向服务器验证…' : cooldown > 0 ? `已临时锁定（${fmtCountdown(cooldown)}）` : '验证口令并解锁'}
          </button>
        </form>

        <div className="mt12 flex gap4 muted" style={{ fontSize: 11, lineHeight: 1.6, alignItems: 'flex-start' }}>
          <ShieldCheck size={13} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            口令只存于服务器哈希文件中，不在前端代码里。连续输错 5 次将锁定该 IP 15 分钟；会话 Cookie 为 HttpOnly 加密签名，锁定后同时清空浏览器内存中的 API 密钥。
          </span>
        </div>
      </div>
    </div>
  );
}

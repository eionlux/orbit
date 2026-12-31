import React, { useEffect, useState } from 'react';
import { Lock, Settings as SettingsIcon, Sun, Moon, ShieldCheck, KeyRound } from 'lucide-react';
import { AppProvider, useApp } from './state/AppContext';
import { ConfirmModalHost, ToastHost } from './components/Modal';
import { GateScreen } from './components/GateScreen';
import { UnlockModal } from './components/UnlockModal';
import { HomePage } from './pages/HomePage';
import { TradePage } from './pages/TradePage';
import { MarketsPage } from './pages/MarketsPage';
import { PositionsPage } from './pages/PositionsPage';
import { AssetsPage } from './pages/AssetsPage';
import { LegendPage } from './pages/LegendPage';
import { SettingsPage } from './pages/SettingsPage';
import { PageKey } from './types';

function Shell() {
  const {
    page, navigate, theme, toggleTheme, activeCred, unlocked, profiles,
    setActiveProfile, positions, lockVault, gateState, gateLock,
  } = useApp();
  const [unlockOpen, setUnlockOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setUnlockOpen(true);
    window.addEventListener('orbit:open-unlock', onOpen);
    return () => window.removeEventListener('orbit:open-unlock', onOpen);
  }, []);

  if (gateState === 'locked') return <GateScreen />;
  if (gateState === 'checking') {
    return (
      <div className="gate-wrap">
        <div className="muted" style={{ fontSize: 14 }}>正在检查访问会话…</div>
      </div>
    );
  }

  const navItems: Array<{ key: PageKey; label: string }> = [
    { key: 'home', label: '首页' },
    { key: 'trade', label: '交易终端' },
    { key: 'markets', label: '行情' },
    { key: 'positions', label: '持仓' },
    { key: 'assets', label: '资产' },
    { key: 'legend', label: 'Legend' },
  ];

  const unlockedIds = profiles.map((p) => p.id).filter((id) => Boolean(unlocked[id]));

  return (
    <div>
      <header className="topbar">
        <button className="brand btn-ghost" onClick={() => navigate('home')} style={{ background: 'none', border: 'none' }}>
          <span className="brand-mark" />
          <span>Orbit</span>
          <span className="tag tag-muted" style={{ fontSize: 10 }}>PRO</span>
        </button>

        <nav className="topnav">
          {navItems.map((n) => (
            <button key={n.key} className={`topnav-btn ${page === n.key ? 'active' : ''}`} onClick={() => navigate(n.key)}>
              {n.label}
              {n.key === 'positions' && positions.length > 0 && <span className="count-pill">{positions.length}</span>}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          {activeCred ? (
            <div className="flex gap4" style={{ background: 'var(--bg-input)', border: '1px solid var(--line-strong)', borderRadius: 5, padding: '2px 6px' }}>
              <ShieldCheck size={13} className="txt-1" style={{ marginLeft: 2 }} />
              <select
                className="select"
                style={{ width: 'auto', maxWidth: 150, border: 'none', background: 'transparent', padding: '3px 2px', fontSize: 12, fontWeight: 600 }}
                value={activeCred ? (unlockedIds.find((id) => unlocked[id] === activeCred) || '') : ''}
                onChange={(e) => setActiveProfile(e.target.value)}
                title="切换当前使用的已解锁 API 账户"
              >
                {unlockedIds.map((id) => (
                  <option key={id} value={id}>{unlocked[id].label}{unlocked[id].demoTrading ? '（模拟）' : ''}</option>
                ))}
              </select>
              <button className="btn btn-ghost btn-xs" title="锁定保险库并清除内存密钥" onClick={lockVault}><Lock size={13} /></button>
            </div>
          ) : profiles.length > 0 ? (
            <button className="btn btn-sm btn-outline" onClick={() => setUnlockOpen(true)}><Lock size={13} /> 解锁密钥</button>
          ) : (
            <button className="btn btn-sm btn-primary" onClick={() => navigate('settings')}>绑定 API 账户</button>
          )}

          <button className="btn btn-sm btn-outline" title="立即注销登录并清除内存密钥，下次需重新登录超级管理员账号" onClick={gateLock}><KeyRound size={13} /> 退出登录</button>
          <button className="btn btn-ghost btn-sm" title={theme === 'dark' ? '切换白色皮肤' : '切换黑色皮肤'} onClick={toggleTheme}>
            {theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
          <button className={`btn btn-ghost btn-sm ${page === 'settings' ? 'active' : ''}`} title="API 与系统设置" onClick={() => navigate('settings')}><SettingsIcon size={15} /></button>
        </div>
      </header>

      {page === 'home' && <HomePage />}
      {page === 'trade' && <TradePage />}
      {page === 'markets' && <MarketsPage />}
      {page === 'positions' && <PositionsPage />}
      {page === 'assets' && <AssetsPage />}
      {page === 'legend' && <LegendPage />}
      {page === 'settings' && <SettingsPage />}

      <UnlockModal open={unlockOpen} onClose={() => setUnlockOpen(false)} />
      <ConfirmModalHost />
      <ToastHost />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

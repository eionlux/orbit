import React from 'react';
import { Settings as SettingsIcon, Sun, Moon, ShieldCheck, KeyRound } from 'lucide-react';
import { AppProvider, useApp } from './state/AppContext';
import { ConfirmModalHost, ToastHost } from './components/Modal';
import { GateScreen } from './components/GateScreen';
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
    page, navigate, theme, toggleTheme, activeCred, profiles, activeProfileId,
    setActiveProfile, positions, gateState, gateLock, legacyLockedCount,
  } = useApp();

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

  const readyIds = profiles.filter((p) => p.kdfIter === 0).map((p) => p.id);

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
          {readyIds.length > 0 ? (
            <div className="flex gap4" style={{ background: 'var(--bg-input)', border: '1px solid var(--line-strong)', borderRadius: 5, padding: '2px 6px' }}>
              <ShieldCheck size={13} className="txt-1" style={{ marginLeft: 2 }} />
              <select
                className="select"
                style={{ width: 'auto', maxWidth: 150, border: 'none', background: 'transparent', padding: '3px 2px', fontSize: 12, fontWeight: 600 }}
                value={activeProfileId && readyIds.includes(activeProfileId) ? activeProfileId : readyIds[0]}
                onChange={(e) => setActiveProfile(e.target.value)}
                title="切换当前使用的 API 账户（自动加载，无需解锁密码）"
              >
                {profiles.filter((p) => readyIds.includes(p.id)).map((p) => (
                  <option key={p.id} value={p.id}>{p.label}{p.demoTrading ? '（模拟）' : ''}</option>
                ))}
              </select>
            </div>
          ) : legacyLockedCount > 0 ? (
            <button className="btn btn-sm btn-outline" onClick={() => navigate('settings')}><KeyRound size={13} /> 迁移旧 API 账户</button>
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

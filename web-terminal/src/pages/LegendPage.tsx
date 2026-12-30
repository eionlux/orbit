import React, { useState } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';

export function LegendPage() {
  const [src, setSrc] = useState('https://www.coinglass.com/zh/legend');
  const [key, setKey] = useState(0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 52px)', minHeight: 560 }}>
      <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--line)', background: 'var(--bg-panel)' }} className="between wrap gap8">
        <div>
          <strong style={{ fontSize: 15 }}>Legend · 专业清算热力图与订单流图表</strong>
          <div className="muted" style={{ fontSize: 11.5 }}>数据源：CoinGlass Legend（外部站点若限制 iframe 嵌入，请点右侧新窗口打开）</div>
        </div>
        <div className="flex gap8">
          <button className="btn btn-sm" onClick={() => { setSrc('https://www.coinglass.com/zh/legend'); setKey((k) => k + 1); }}><RotateCw size={13} /> 重置页面</button>
          <a className="btn btn-sm btn-primary" href="https://www.coinglass.com/zh/legend" target="_blank" rel="noreferrer"><ExternalLink size={13} /> 新窗口打开 CoinGlass ↗</a>
        </div>
      </div>
      <div className="flex gap12" style={{ padding: '8px 18px', background: 'var(--bg-panel-2)', borderBottom: '1px solid var(--line)', fontSize: 12, flexWrap: 'wrap' }}>
        <span className="txt-2">快捷入口：</span>
        <button className="btn btn-xs btn-ghost" onClick={() => { setSrc('https://www.coinglass.com/zh/legend'); setKey((k) => k + 1); }}>Legend 主页</button>
        <button className="btn btn-xs btn-ghost" onClick={() => { setSrc('https://www.coinglass.com/zh/pro/futures/LiquidationHeatMap'); setKey((k) => k + 1); }}>清算热力图</button>
        <button className="btn btn-xs btn-ghost" onClick={() => { setSrc('https://www.coinglass.com/zh/funding-rate'); setKey((k) => k + 1); }}>资金费率</button>
        <button className="btn btn-xs btn-ghost" onClick={() => { setSrc('https://www.coinglass.com/zh/LongShortRatio'); setKey((k) => k + 1); }}>多空比</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, background: '#fff' }}>
        <iframe
          key={`${src}-${key}`}
          src={src}
          title="CoinGlass Legend"
          style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
}

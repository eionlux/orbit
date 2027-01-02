import React from 'react';
import { GripHorizontal } from 'lucide-react';

export function OverlayLineView({
  kind,
  y,
  priceText,
  pnlText,
  live,
  dragging,
  onPointerDown,
  onClick,
}: {
  kind: 'cost' | 'tp' | 'sl';
  y: number;
  priceText: string;
  pnlText?: string | null;
  live?: boolean;
  dragging?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onClick?: () => void;
}) {
  const lineColor = kind === 'tp' ? 'var(--up)' : kind === 'sl' ? 'var(--down)' : 'var(--text-2)';
  const dash = kind === 'cost' ? 'dashed' : live && !dragging ? 'solid' : 'dashed';
  const tag = kind === 'tp' ? 'TP 止盈' : kind === 'sl' ? 'SL 止损' : '成本';
  const cls = kind === 'tp' ? 'ov-chip tp' : kind === 'sl' ? 'ov-chip sl' : 'ov-chip cost';

  return (
    <div
      className={`ov-line ${dragging ? 'dragging' : ''}`}
      style={{ top: y }}
      data-testid={`ov-${kind}-line`}
      data-y={y}
    >
      <div
        className="ov-line-stroke"
        style={{ borderTopColor: lineColor, borderTopStyle: dash }}
      />
      {kind === 'cost' ? (
        <div
          className={cls}
          style={{ pointerEvents: onClick ? 'auto' : 'none' }}
          onClick={onClick}
          title="点击查看或修改止盈止损"
          data-testid="ov-cost-chip"
        >
          <strong>{tag}</strong>
          <span className="num">{priceText}</span>
          {pnlText ? <span className="ov-pnl">{pnlText}</span> : null}
        </div>
      ) : (
        <>
          <div
            className="ov-line-hit"
            onPointerDown={onPointerDown}
            style={{ cursor: 'ns-resize' }}
          />
          <div
            className={cls}
            onPointerDown={onPointerDown}
            style={{ cursor: 'ns-resize' }}
            title="按住上下拖动调整触发价格"
            data-testid={kind === 'tp' ? 'ov-tp-chip' : 'ov-sl-chip'}
          >
            <GripHorizontal size={11} />
            <strong>{tag}</strong>
            <span className="num" data-testid={kind === 'tp' ? 'ov-tp-val' : 'ov-sl-val'}>{priceText}</span>
            {pnlText ? <span className="ov-pnl">{pnlText}</span> : null}
          </div>
        </>
      )}
    </div>
  );
}

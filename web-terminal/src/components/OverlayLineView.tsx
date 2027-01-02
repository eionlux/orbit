import React from 'react';
import { GripHorizontal, X, ChevronsUpDown } from 'lucide-react';

export function OverlayLineView({
  kind,
  y,
  priceText,
  pnlText,
  live,
  dragging,
  onPointerDown,
  onRemove,
  onPullStart,
  liveHint,
  onLoadLive,
  onConfirm,
}: {
  kind: 'cost' | 'tp' | 'sl';
  y: number;
  priceText: string;
  pnlText?: string | null;
  live?: boolean;
  dragging?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onRemove?: () => void;
  onPullStart?: (e: React.PointerEvent) => void;
  liveHint?: string;
  onLoadLive?: () => void;
  onConfirm?: () => void;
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
        <div className="ov-cost-group">
          <div className={cls} data-testid="ov-cost-chip" title="当前成本价">
            <strong>{tag}</strong>
            <span className="num">{priceText}</span>
            {pnlText ? <span className="ov-pnl">{pnlText}</span> : null}
          </div>
          <button
            type="button"
            className="ov-pull-handle"
            data-testid="ov-pull-handle"
            title="按住这个把手：往上拉出止盈线，往下拉出止损线"
            onPointerDown={onPullStart}
          >
            <ChevronsUpDown size={12} />
            <span>止盈/止损</span>
          </button>
          {liveHint && onLoadLive ? (
            <button
              type="button"
              className="ov-live-pill"
              title="把交易所当前已挂的止盈止损价拉到图上继续拖动调整"
              onClick={onLoadLive}
            >
              {liveHint}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div
            className="ov-line-hit"
            onPointerDown={onPointerDown}
            style={{ cursor: 'ns-resize' }}
          />
          <div className="ov-tpsl-group">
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
            {onRemove ? (
              <span
                className="ov-chip-del"
                data-testid={kind === 'tp' ? 'ov-tp-remove' : 'ov-sl-remove'}
                title="移除这条草稿线（不影响交易所已有订单）"
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                onClick={(e) => { e.stopPropagation(); onRemove(); }}
              >
                <X size={11} />
              </span>
            ) : null}
          </div>
              {onConfirm && (
                <button
                  type="button"
                  className="ov-confirm-btn"
                  data-testid="tp-sl-line-confirm"
                  title="把图上拉出的止盈/止损草稿确认挂到交易所"
                  onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                  onClick={(e) => { e.stopPropagation(); onConfirm(); }}
                >
                  确认挂到交易所
                </button>
              )}
            </div>
        </>
      )}
    </div>
  );
}

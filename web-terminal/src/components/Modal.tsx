import React, { useEffect, useState } from 'react';
import { X, AlertTriangle, CheckCircle2, Info, Check } from 'lucide-react';
import { useApp } from '../state/AppContext';

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  large,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  large?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal-box ${large ? 'modal-lg' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="flex gap8">{title}</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭"><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModalHost() {
  const { confirmState, closeConfirm } = useApp();
  const [checked, setChecked] = useState(false);
  useEffect(() => { setChecked(false); }, [confirmState]);
  if (!confirmState) return null;
  const c = confirmState;
  const disabled = Boolean(c.riskCheckbox && !checked);
  return (
    <Modal
      open={true}
      onClose={() => closeConfirm(false)}
      title={<><AlertTriangle size={18} />{c.title}</>}
      footer={
        <>
          <button className="btn" onClick={() => closeConfirm(false)}>{c.cancelText || '取消'}</button>
          <button className={`btn ${c.danger ? 'btn-risk' : 'btn-primary'}`} disabled={disabled} onClick={() => closeConfirm(true)}>
            {c.confirmText || '确认'}
          </button>
        </>
      }
    >
      {c.lines && c.lines.length > 0 && (
        <div className="mb12">
          {c.lines.map((line, i) =>
            typeof line === 'string' ? (
              <div key={i} className="hint" style={{ padding: '4px 0' }}>{line}</div>
            ) : (
              <div key={i} className="confirm-line">
                <span className="txt-2">{line[0]}</span>
                <span className="mono num-strong" style={{ textAlign: 'right' }}>{line[1]}</span>
              </div>
            ),
          )}
        </div>
      )}
      {c.riskNote && (
        <div className="error-banner mb12" style={{ display: 'block', fontSize: 12.5, lineHeight: 1.6 }}>
          <strong>风险提示：</strong>{c.riskNote}
        </div>
      )}
      {c.riskCheckbox && (
        <label className="flex gap8" style={{ cursor: 'pointer', fontSize: 12.5, marginTop: 10 }}>
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} style={{ accentColor: 'var(--text-1)', width: 15, height: 15 }} />
          <span>{c.riskCheckbox}</span>
        </label>
      )}
    </Modal>
  );
}

export function ToastHost() {
  const { toasts } = useApp();
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={`toast-item ${t.kind}`}>
          {t.kind === 'success' ? <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} /> : t.kind === 'error' ? <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> : <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />}
          <div className="grow">{t.text}</div>
        </div>
      ))}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';
import { Modal } from './Modal';
import { useApp } from '../state/AppContext';

export function UnlockModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { unlockVault, notify, profiles } = useApp();
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (!open) { setPw(''); setErr(''); } }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) return;
    setBusy(true);
    setErr(null);
    try {
      const n = await unlockVault(pw);
      notify('success', `保险库已解锁（${n} 个 API 账户可用），密钥仅驻留内存`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '解锁失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={<><Lock size={16} />解锁 API 保险库</>} footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy || !pw} onClick={submit}>{busy ? '解密中（PBKDF2 25万次）…' : '解锁'}</button></>}>
      <form onSubmit={submit}>
        <div className="hint mb12">本机浏览器已保存 {profiles.length} 个加密 API 账户（PBKDF2 250,000 次 + AES-256-CBC）。输入主密码解密后密钥只保留在当前页面内存中，刷新页面即需重新解锁。</div>
        <div className="field-label">加密主密码</div>
        <div className="input-wrap">
          <input className="input" type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="输入主密码" autoFocus />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow(!show)}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
        </div>
        {err && <div className="error-banner mt12" style={{ fontSize: 12 }}>{err}</div>}
      </form>
    </Modal>
  );
}

import React, { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { readError } from '../lib/api';

export const ChangePasswordModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) {
      setError('兩次輸入的新密碼不一致。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setDone(true);
    } catch (err: any) {
      setError(err?.message || '變更失敗');
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-slate-900">變更密碼</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="關閉">
            <X className="w-4 h-4" />
          </button>
        </div>
        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              密碼已更新(其他裝置上的登入已失效)。
            </p>
            <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200">
              關閉
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input className={inputClass} type="password" placeholder="目前密碼" value={current}
              onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            <input className={inputClass} type="password" placeholder="新密碼(至少 8 字元,含大小寫與符號)" value={next}
              onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
            <input className={inputClass} type="password" placeholder="再次輸入新密碼" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <div className="flex justify-end space-x-2 pt-1">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100">
                取消
              </button>
              <button type="submit" disabled={busy}
                className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 flex items-center">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : '更新密碼'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

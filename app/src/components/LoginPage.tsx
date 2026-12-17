import React, { useState } from 'react';
import { ShieldAlert, Loader2, Eye, EyeOff, ArrowLeft, MailCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { readError } from '../lib/api';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 px-4">
    <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-8">
      <div className="flex items-center justify-center space-x-3 mb-6">
        <div className="p-2.5 bg-gradient-to-tr from-blue-600 via-indigo-600 to-sky-500 rounded-xl shadow-md shadow-blue-500/20">
          <ShieldAlert className="w-6 h-6 text-white" />
        </div>
        <span className="font-extrabold text-2xl tracking-tight text-slate-900">
          Sentinel<span className="text-blue-600">CVE</span>
        </span>
      </div>
      {children}
    </div>
  </div>
);

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotSent, setForgotSent] = useState<null | { emailConfigured: boolean }>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await login(username.trim(), password);
    if (err) {
      setError(err);
      setPassword('');
    }
    setBusy(false);
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: username.trim() }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setForgotSent(await res.json());
    } catch (err: any) {
      setError(err?.message || '送出失敗,請稍後再試。');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'forgot') {
    return (
      <Shell>
        <h1 className="text-lg font-bold text-slate-900 mb-1">忘記密碼</h1>
        {forgotSent ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-start space-x-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
              <MailCheck className="w-4 h-4 mt-0.5 shrink-0" />
              <span>若帳號存在且已登錄 Email,重設連結將寄至該信箱(30 分鐘內有效)。</span>
            </div>
            {!forgotSent.emailConfigured && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
                系統尚未設定 Email(SMTP),無法寄出信件,請聯絡系統管理員協助重設密碼。
              </p>
            )}
            <button
              onClick={() => {
                setMode('login');
                setForgotSent(null);
              }}
              className="text-sm text-blue-600 hover:underline"
            >
              返回登入
            </button>
          </div>
        ) : (
          <form onSubmit={handleForgot} className="mt-4 space-y-4">
            <p className="text-sm text-slate-500">輸入帳號或 Email,我們會寄送重設密碼連結給您。</p>
            <input
              className={inputClass}
              placeholder="帳號或 Email"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
              required
            />
            <p className="text-xs text-slate-400">cveadmin 為內建最高權限帳號,不支援 Email 重設,請聯絡伺服器管理者。</p>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : '寄送重設連結'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className="flex items-center text-sm text-slate-500 hover:text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              返回登入
            </button>
          </form>
        )}
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-lg font-bold text-slate-900 mb-1">登入</h1>
      <p className="text-sm text-slate-500">CVE 漏洞即時監控與自動警報系統</p>
      <form onSubmit={handleLogin} className="mt-5 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">帳號</label>
          <input
            className={inputClass}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">密碼</label>
          <div className="relative">
            <input
              className={`${inputClass} pr-10`}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label={showPassword ? '隱藏密碼' : '顯示密碼'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {error && <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full flex items-center justify-center py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : '登入'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('forgot');
            setError(null);
          }}
          className="text-sm text-blue-600 hover:underline"
        >
          忘記密碼?
        </button>
      </form>
    </Shell>
  );
};

export const ResetPasswordPage: React.FC<{ token: string; onDone: () => void }> = ({ token, onDone }) => {
  const [valid, setValid] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  React.useEffect(() => {
    fetch(`/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d) => setValid(!!d.valid))
      .catch(() => setValid(false));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('兩次輸入的密碼不一致。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setDone(true);
    } catch (err: any) {
      setError(err?.message || '重設失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <h1 className="text-lg font-bold text-slate-900 mb-3">重設密碼</h1>
      {valid === null && <p className="text-sm text-slate-500">驗證連結中...</p>}
      {valid === false && !done && (
        <div className="space-y-3">
          <p className="text-sm text-rose-600">重設連結無效或已過期,請重新申請。</p>
          <button onClick={onDone} className="text-sm text-blue-600 hover:underline">
            返回登入
          </button>
        </div>
      )}
      {done && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            密碼已更新,請以新密碼登入。
          </p>
          <button onClick={onDone} className="text-sm text-blue-600 hover:underline">
            前往登入
          </button>
        </div>
      )}
      {valid && !done && (
        <form onSubmit={submit} className="space-y-4">
          <input
            className={inputClass}
            type="password"
            placeholder="新密碼(至少 8 字元,含大小寫與符號)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <input
            className={inputClass}
            type="password"
            placeholder="再次輸入新密碼"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : '設定新密碼'}
          </button>
        </form>
      )}
    </Shell>
  );
};

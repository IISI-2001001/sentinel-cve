import { useAuth } from '../auth/AuthContext';
import React, { useEffect, useState } from 'react';
import {
  Building2,
  UserCheck,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Pencil,
  KeyRound,
  Lock,
  Unlock,
  ShieldCheck,
} from 'lucide-react';
import { readError } from '../lib/api';

interface Department {
  id: string;
  name: string;
  createdAt: string;
}

interface UserEntry {
  id: string;
  name: string;
  username?: string | null;
  email?: string | null;
  department?: string | null;
  role: string;
  loginEnabled: boolean;
  hasPassword: boolean;
  locked: boolean;
  protectedAccount: boolean;
  lastLoginAt?: string | null;
}

interface UserForm {
  id: string | null;
  name: string;
  email: string;
  department: string;
  loginEnabled: boolean;
  username: string;
  password: string;
  protectedAccount: boolean;
  hasPassword: boolean;
  role: string;
}

interface RoleOption {
  id: string;
  name: string;
}

const EMPTY_FORM: UserForm = {
  id: null,
  name: '',
  email: '',
  department: '',
  loginEnabled: false,
  username: '',
  password: '',
  protectedAccount: false,
  hasPassword: false,
  role: '',
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const inputClass =
  'w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500 shadow-2xs disabled:bg-slate-100 disabled:text-slate-400';

/**
 * 「使用者管理」頁面（僅 cveadmin 可見）：維護部門清單與使用者。
 * 使用者同時是「專案管理」的專案經理/通知收件人，並可被開通為可登入帳號（帳號 + 密碼）。
 */
export const OrgDirectoryManager: React.FC = () => {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<UserEntry[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const { user: me } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newDeptName, setNewDeptName] = useState('');
  const [savingDept, setSavingDept] = useState(false);
  const [form, setForm] = useState<UserForm | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [orgRes, userRes, roleRes] = await Promise.all([fetch('/api/org-directory'), fetch('/api/users'), fetch('/api/roles')]);
      if (!orgRes.ok) throw new Error(await readError(orgRes, '載入失敗'));
      if (!userRes.ok) throw new Error(await readError(userRes, '載入失敗'));
      setDepartments((await orgRes.json()).departments || []);
      setUsers(await userRes.json());
      if (roleRes.ok) setRoles((await roleRes.json()).roles || []);
    } catch (err: any) {
      setError(err.message || '載入組織與使用者資料失敗');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddDepartment = async () => {
    if (!newDeptName.trim()) return;
    setSavingDept(true);
    setError(null);
    try {
      const res = await fetch('/api/org-directory/departments', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: newDeptName.trim() }),
      });
      if (!res.ok) throw new Error(await readError(res, '新增失敗'));
      setNotice(`已新增部門「${newDeptName.trim()}」。`);
      setNewDeptName('');
      await load();
    } catch (err: any) {
      setError(err.message || '新增部門失敗');
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDepartment = async (entry: Department) => {
    if (!window.confirm(`確定要刪除部門「${entry.name}」嗎？`)) return;
    setError(null);
    try {
      const res = await fetch(`/api/org-directory/departments/${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await readError(res, '刪除失敗'));
      await load();
    } catch (err: any) {
      setError(err.message || '刪除部門失敗');
    }
  };

  const roleName = (id: string) => (id === 'SUPERADMIN' ? '管理員' : roles.find((r) => r.id === id)?.name || id);

  const openEdit = (u: UserEntry) => {
    setFormError(null);
    setForm({
      id: u.id,
      name: u.name,
      email: u.email || '',
      department: u.department || '',
      loginEnabled: u.loginEnabled,
      username: u.username || '',
      password: '',
      protectedAccount: u.protectedAccount,
      hasPassword: u.hasPassword,
      role: u.role,
    });
  };

  const handleSaveUser = async () => {
    if (!form) return;
    setSavingUser(true);
    setFormError(null);
    try {
      if (form.id === null) {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            name: form.name,
            email: form.email,
            department: form.department,
            loginEnabled: form.loginEnabled,
            username: form.username,
            password: form.password,
            role: form.role,
          }),
        });
        if (!res.ok) throw new Error(await readError(res, '新增失敗'));
        setNotice(`已新增使用者「${form.name.trim()}」。`);
      } else {
        if (form.password) {
          const pwRes = await fetch(`/api/users/${encodeURIComponent(form.id)}/password`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ password: form.password }),
          });
          if (!pwRes.ok) throw new Error(await readError(pwRes, '設定密碼失敗'));
        }
        const res = await fetch(`/api/users/${encodeURIComponent(form.id)}`, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify(
            form.protectedAccount
              ? { email: form.email, department: form.department }
              : {
                  name: form.name,
                  email: form.email,
                  department: form.department,
                  loginEnabled: form.loginEnabled,
                  username: form.username,
                  ...(form.id === me?.id || !form.role ? {} : { role: form.role }),
                },
          ),
        });
        if (!res.ok) throw new Error(await readError(res, '更新失敗'));
        setNotice(`已更新使用者「${form.name.trim()}」。`);
      }
      setForm(null);
      await load();
    } catch (err: any) {
      setFormError(err.message || '儲存失敗');
    } finally {
      setSavingUser(false);
    }
  };

  const handleUnlock = async (u: UserEntry) => {
    setError(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(u.id)}/unlock`, { method: 'POST' });
      if (!res.ok) throw new Error(await readError(res, '解除鎖定失敗'));
      setNotice(`已解除「${u.name}」的鎖定。`);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (u: UserEntry) => {
    if (!window.confirm(`確定要刪除使用者「${u.name}」嗎？`)) return;
    setError(null);
    try {
      let res = await fetch(`/api/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        if (!window.confirm(`${data.error || '此使用者仍被專案引用'}\n\n仍要刪除嗎？（專案的通知收件人將失效）`)) return;
        res = await fetch(`/api/users/${encodeURIComponent(u.id)}?force=true`, { method: 'DELETE' });
      }
      if (!res.ok) throw new Error(await readError(res, '刪除失敗'));
      await load();
    } catch (err: any) {
      setError(err.message || '刪除使用者失敗');
    }
  };

  const statusBadge = (u: UserEntry) => {
    if (u.locked) {
      return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-rose-50 text-rose-700 border border-rose-200">已鎖定</span>;
    }
    if (u.loginEnabled) {
      return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">可登入</span>;
    }
    return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-500 border border-slate-200">未開通</span>;
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center space-x-2 px-3 py-2.5 bg-red-50 text-red-800 border border-red-200 rounded-xl text-xs font-bold">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center space-x-2 px-3 py-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Departments */}
        <div className="border border-slate-200 rounded-2xl overflow-hidden self-start">
          <div className="bg-slate-50 border-b border-slate-200 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-700 uppercase flex items-center space-x-1.5">
              <Building2 className="w-3.5 h-3.5 text-blue-600" />
              <span>所屬部門清單</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newDeptName}
                onChange={(e) => setNewDeptName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddDepartment()}
                placeholder="輸入部門名稱"
                className={inputClass}
              />
              <button
                type="button"
                disabled={savingDept || !newDeptName.trim()}
                onClick={handleAddDepartment}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm disabled:opacity-50 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增</span>
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {loading && <div className="px-4 py-6 text-center text-slate-400 text-xs">載入中...</div>}
            {!loading && departments.length === 0 && (
              <div className="px-4 py-6 text-center text-slate-400 text-xs">尚無部門資料，請於上方新增。</div>
            )}
            {!loading &&
              departments.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50/60">
                  <span className="text-xs font-bold text-slate-900">{entry.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteDepartment(entry)}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                    title="刪除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
          </div>
        </div>

        {/* Users */}
        <div className="xl:col-span-2 border border-slate-200 rounded-2xl overflow-hidden">
          <div className="bg-slate-50 border-b border-slate-200 p-4 flex items-center justify-between">
            <div className="text-xs font-bold text-slate-700 uppercase flex items-center space-x-1.5">
              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>使用者清單（共 {users.length} 位）</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setForm({ ...EMPTY_FORM });
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增使用者</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-xs">
              <thead className="bg-slate-50/60 text-slate-500 text-left">
                <tr>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">姓名</th>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">Email</th>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">部門</th>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">帳號</th>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">角色</th>
                  <th className="px-4 py-2 font-semibold whitespace-nowrap">登入狀態</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">載入中...</td>
                  </tr>
                )}
                {!loading &&
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        <div className="flex items-center space-x-1.5 whitespace-nowrap">
                          <span>{u.name}</span>
                          {u.protectedAccount && (
                            <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded">
                              <ShieldCheck className="w-3 h-3 mr-0.5" />
                              最高權限
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{u.email || <span className="text-slate-400">未設定</span>}</td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{u.department || <span className="text-slate-400">—</span>}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">{u.username || <span className="text-slate-400">—</span>}</td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{u.loginEnabled || u.username ? roleName(u.role) : <span className="text-slate-400">—</span>}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{statusBadge(u)}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end space-x-1">
                          {u.locked && (
                            <button type="button" onClick={() => handleUnlock(u)} title="解除鎖定"
                              className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-600">
                              <Unlock className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button type="button" onClick={() => openEdit(u)} title="編輯 / 設定密碼"
                            className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {u.protectedAccount ? (
                            <span className="p-1.5 text-slate-300" title="內建最高權限帳號不可刪除">
                              <Lock className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <button type="button" onClick={() => handleDeleteUser(u)} title="刪除"
                              className="p-1.5 rounded-lg hover:bg-red-50 text-red-600">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              {form.id === null ? '新增使用者' : `編輯使用者：${form.name}`}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">姓名</label>
              <input className={inputClass} value={form.name} disabled={form.protectedAccount}
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email（通知、忘記密碼用，選填）</label>
              <input className={inputClass} type="email" value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">所屬部門（選填）</label>
              <select className={inputClass} value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}>
                <option value="">未指定</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.name}>{d.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  登入帳號（留空時，開通登入會預設取 Email @ 前面的部分）
                </label>
                <input className={inputClass} value={form.username} autoComplete="off"
                  disabled={form.protectedAccount}
                  placeholder={form.email.includes('@') ? form.email.split('@')[0].trim() : ''}
                  onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </div>
              <div>
                <label className="flex items-center text-[11px] font-semibold text-slate-600 mb-1">
                  <KeyRound className="w-3 h-3 mr-1" />
                  {form.id === null || !form.hasPassword ? '密碼（至少 8 字元，含大小寫與符號）' : '重設密碼（留空表示不變更）'}
                </label>
                <input className={inputClass} type="password" value={form.password} autoComplete="new-password"
                  onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
              {!form.protectedAccount && form.id !== me?.id && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">角色（決定可使用的系統管理功能）</label>
                  <select className={inputClass} value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    <option value="">預設（一般使用者）</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {!form.protectedAccount && (
                <label className="flex items-center space-x-2 text-xs font-bold text-slate-700">
                  <input type="checkbox" checked={form.loginEnabled}
                    onChange={(e) => setForm({ ...form, loginEnabled: e.target.checked })} />
                  <span>允許登入系統</span>
                </label>
              )}
            </div>
            {formError && <p className="text-xs font-bold text-rose-600">{formError}</p>}
            <div className="flex justify-end space-x-2 pt-1">
              <button type="button" onClick={() => setForm(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
                取消
              </button>
              <button type="button" disabled={savingUser || !form.name.trim()} onClick={handleSaveUser}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                儲存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

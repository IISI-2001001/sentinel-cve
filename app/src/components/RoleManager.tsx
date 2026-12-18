import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Lock, Plus, Save, Trash2 } from 'lucide-react';
import { readError } from '../lib/api';
import type { PermissionLevel } from '../auth/AuthContext';

interface FeatureInfo {
  id: string;
  name: string;
  description: string;
  adminOnly: boolean;
  sensitive: boolean;
}

interface RoleInfo {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  permissions: Record<string, PermissionLevel>;
  members: string[];
}

interface Draft {
  id: string | null;
  name: string;
  description: string;
  permissions: Record<string, PermissionLevel>;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const inputClass =
  'w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500 shadow-2xs disabled:bg-slate-100 disabled:text-slate-400';

const LEVELS: { value: PermissionLevel; label: string; on: string }[] = [
  { value: 'none', label: '無', on: 'bg-white text-slate-600 shadow-2xs' },
  { value: 'view', label: '檢視', on: 'bg-blue-100 text-blue-700' },
  { value: 'manage', label: '管理', on: 'bg-blue-600 text-white' },
];

export const RoleManager: React.FC = () => {
  const [features, setFeatures] = useState<FeatureInfo[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const emptyPermissions = (fs: FeatureInfo[]) =>
    Object.fromEntries(fs.map((f) => [f.id, 'none'])) as Record<string, PermissionLevel>;

  const select = (role: RoleInfo) => {
    setSelectedId(role.id);
    setDraft({ id: role.id, name: role.name, description: role.description, permissions: { ...role.permissions } });
  };

  const load = async (keepId?: string | null) => {
    try {
      const res = await fetch('/api/roles');
      if (!res.ok) throw new Error(await readError(res, '載入角色失敗'));
      const data = await res.json();
      setFeatures(data.features || []);
      const list: RoleInfo[] = data.roles || [];
      setRoles(list);
      const target = list.find((r) => r.id === (keepId ?? selectedId)) || list[0];
      if (target) select(target);
    } catch (err: any) {
      setNotice({ ok: false, text: err.message || '載入角色失敗' });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = roles.find((r) => r.id === selectedId) || null;
  const readOnly = !!current?.builtin;

  const startNew = (copyFrom?: RoleInfo) => {
    setSelectedId(null);
    setDraft({
      id: null,
      name: copyFrom ? `${copyFrom.name} 複本` : '',
      description: copyFrom?.description || '',
      permissions: copyFrom ? { ...copyFrom.permissions } : emptyPermissions(features),
    });
  };

  const setLevel = (feature: string, level: PermissionLevel) => {
    if (!draft) return;
    setDraft({ ...draft, permissions: { ...draft.permissions, [feature]: level } });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(draft.id ? `/api/roles/${encodeURIComponent(draft.id)}` : '/api/roles', {
        method: draft.id ? 'PUT' : 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: draft.name, description: draft.description, permissions: draft.permissions }),
      });
      if (!res.ok) throw new Error(await readError(res, '儲存失敗'));
      const saved = await res.json();
      setNotice({ ok: true, text: `已儲存角色「${draft.name.trim()}」，異動立即生效。` });
      await load(saved.id);
    } catch (err: any) {
      setNotice({ ok: false, text: err.message || '儲存失敗' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!current || current.builtin) return;
    if (!window.confirm(`確定要刪除角色「${current.name}」嗎？`)) return;
    setNotice(null);
    try {
      const res = await fetch(`/api/roles/${encodeURIComponent(current.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await readError(res, '刪除失敗'));
      setNotice({ ok: true, text: `已刪除角色「${current.name}」。` });
      setSelectedId(null);
      await load(null);
    } catch (err: any) {
      setNotice({ ok: false, text: err.message || '刪除失敗' });
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
            notice.ok ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {notice.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5">
        <div className="space-y-2">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => select(r)}
              className={`w-full text-left p-3 rounded-xl border text-xs ${
                selectedId === r.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 truncate">{r.name}</span>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                    r.builtin ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  {r.builtin ? '內建' : '自訂'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{r.members.length} 位使用者</div>
            </button>
          ))}
          <button
            type="button"
            onClick={() => startNew()}
            className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold inline-flex items-center justify-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增角色</span>
          </button>
        </div>

        {draft && (
          <div className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">角色名稱</label>
                <input
                  className={inputClass}
                  value={draft.name}
                  disabled={readOnly}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">說明（選填）</label>
                <input
                  className={inputClass}
                  value={draft.description}
                  disabled={readOnly}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
            </div>

            {readOnly && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                內建「管理員」角色擁有全部權限，不可修改或刪除。
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-extrabold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">功能</th>
                    <th className="px-4 py-2.5 text-center">權限</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {features.map((f) => {
                    const locked = readOnly || f.adminOnly;
                    const level = readOnly ? 'manage' : f.adminOnly ? 'none' : draft.permissions[f.id] || 'none';
                    return (
                      <tr key={f.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-slate-900 flex items-center space-x-1.5">
                            <span>{f.name}</span>
                            {f.adminOnly && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">
                                <Lock className="w-3 h-3 mr-0.5" />僅管理員
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{f.description}</div>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <div className="inline-flex bg-slate-100 border border-slate-200 rounded-xl p-0.5">
                            {LEVELS.map((l) => (
                              <button
                                key={l.value}
                                type="button"
                                disabled={locked}
                                onClick={() => setLevel(f.id, l.value)}
                                className={`px-3 py-1 rounded-lg text-xs font-bold ${
                                  level === l.value ? l.on : 'text-slate-500'
                                } ${locked ? 'opacity-50 cursor-not-allowed' : ''}`}
                              >
                                {l.label}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500">
              「檢視」可查看設定但不能修改，機敏欄位（API Key、密碼、Webhook）以遮罩顯示；「管理」可修改與執行。
            </p>

            {current && current.members.length > 0 && (
              <div className="text-[11px] text-slate-600">
                使用者：{current.members.map((m) => (
                  <span key={m} className="inline-block bg-slate-100 border border-slate-200 rounded-full px-2 py-0.5 mr-1 font-semibold">{m}</span>
                ))}
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                {current && (
                  <button
                    type="button"
                    onClick={() => startNew(current)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold inline-flex items-center space-x-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>複製為新角色</span>
                  </button>
                )}
                {current && !current.builtin && (
                  <button
                    type="button"
                    onClick={remove}
                    className="px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold inline-flex items-center space-x-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>刪除</span>
                  </button>
                )}
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={save}
                  disabled={saving || !draft.name.trim()}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center space-x-2 shadow-md disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? '儲存中...' : '儲存角色'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

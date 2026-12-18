import React, { useEffect, useState } from 'react';
import { Clock, Play, Radio, Calendar, Check, Send, MessageSquare, Mail, RefreshCw, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { VersionMonitorConfig, VersionMonitorProduct, VersionSourceConfig, VersionSourceMeta, VersionSourceSuggestion } from '../types';
import { VersionSourceDialog } from './VersionSourceDialog';

const EMPTY: VersionMonitorConfig = {
  enabled: true,
  intervalMinutes: 1440,
  teamsEnabled: false,
  teamsWebhookUrl: '',
  emailEnabled: false,
  emailRecipientIds: [],
};

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—');
const jsonHeaders = { 'Content-Type': 'application/json' };

interface Props {
  onChanged?: () => void;
}

export const VersionMonitorManager: React.FC<Props> = ({ onChanged }) => {
  const [config, setConfig] = useState<VersionMonitorConfig>(EMPTY);
  const [products, setProducts] = useState<VersionMonitorProduct[]>([]);
  const [orgUsers, setOrgUsers] = useState<{ id: string; name: string; email?: string }[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [testingTeams, setTestingTeams] = useState(false);
  const [meta, setMeta] = useState<VersionSourceMeta>({ generic: [], customs: [] });
  const [filter, setFilter] = useState<'all' | 'none' | 'error' | 'ok'>('all');
  const [dialog, setDialog] = useState<{ product: VersionMonitorProduct; initial?: VersionSourceConfig | null } | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, VersionSourceSuggestion[]>>({});
  const [suggesting, setSuggesting] = useState(false);

  const flash = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    window.setTimeout(() => setNotice(null), 6000);
  };

  const loadConfig = () =>
    fetch('/api/system/version-monitor/config').then((r) => r.json()).then(setConfig).catch(() => undefined);
  const loadProducts = () =>
    fetch('/api/system/version-monitor/products')
      .then((r) => r.json())
      .then((d) => Array.isArray(d) && setProducts(d))
      .catch(() => undefined);

  useEffect(() => {
    loadConfig();
    loadProducts();
    fetch('/api/system/version-monitor/sources/meta').then((r) => r.json()).then((d) => d.generic && setMeta(d)).catch(() => undefined);
    fetch('/api/org-directory')
      .then((r) => r.json())
      .then((d) => setOrgUsers(d.projectManagers || []))
      .catch(() => undefined);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/system/version-monitor/config', {
        method: 'PUT',
        headers: jsonHeaders,
        body: JSON.stringify(config),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setConfig(data);
      flash(true, '產品版本監控設定已儲存');
    } catch (err: any) {
      flash(false, `儲存失敗：${err?.message || '未知錯誤'}`);
    } finally {
      setSaving(false);
    }
  };

  const runCheck = async (url: string, id: string | null) => {
    if (id) setCheckingId(id);
    else setCheckingAll(true);
    try {
      const res = await fetch(url, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      flash(res.ok && data.success !== false, data.message || data.error || (res.ok ? '檢查完成' : '檢查失敗'));
      await Promise.all([loadConfig(), loadProducts()]);
      onChanged?.();
    } catch (err: any) {
      flash(false, err?.message || '無法連線至後端');
    } finally {
      setCheckingAll(false);
      setCheckingId(null);
    }
  };

  const toggleProduct = async (p: VersionMonitorProduct, enabled: boolean) => {
    setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, enabled } : x)));
    await fetch(`/api/system/version-monitor/products/${encodeURIComponent(p.id)}`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify({ enabled }),
    });
  };

  const suggestAll = async () => {
    const targets = products.filter((p) => p.status === 'none');
    if (targets.length === 0) return flash(true, '沒有未設定來源的產品');
    setSuggesting(true);
    const found: Record<string, VersionSourceSuggestion[]> = {};
    try {
      for (const p of targets) {
        const res = await fetch(`/api/system/version-monitor/products/${encodeURIComponent(p.id)}/suggest`, { method: 'POST' });
        const list = await res.json().catch(() => []);
        if (res.ok && Array.isArray(list) && list.length > 0) found[p.id] = list;
      }
      setSuggestions((prev) => ({ ...prev, ...found }));
      flash(true, `已探測 ${targets.length} 項產品，${Object.keys(found).length} 項有建議來源（請逐一確認後套用）`);
    } catch (err: any) {
      flash(false, err?.message || '探測失敗');
    } finally {
      setSuggesting(false);
    }
  };

  const counts = {
    none: products.filter((p) => p.status === 'none').length,
    error: products.filter((p) => p.status === 'error').length,
    ok: products.filter((p) => p.status === 'ok' || p.status === 'pending').length,
  };
  const shown = products.filter((p) =>
    filter === 'all' ? true : filter === 'ok' ? p.status === 'ok' || p.status === 'pending' : p.status === filter,
  );

  const testTeams = async () => {
    setTestingTeams(true);
    try {
      const res = await fetch('/api/system/version-monitor/teams-test', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ webhookUrl: config.teamsWebhookUrl }),
      });
      const data = await res.json().catch(() => ({}));
      flash(res.ok, data.message || data.error || (res.ok ? '已送出' : '推送失敗'));
    } catch (err: any) {
      flash(false, err?.message || '無法連線');
    } finally {
      setTestingTeams(false);
    }
  };

  const toggleCls =
    "w-11 h-6 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all";
  const usersWithEmail = orgUsers.filter((u) => u.email);

  return (
    <div className="space-y-6">
      {notice && (
        <div className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${notice.ok ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
          {notice.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{notice.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="font-bold text-sm text-slate-900 flex items-center space-x-2">
              <Radio className="w-4 h-4 text-emerald-600" />
              <span>全域產品版本監控</span>
            </div>
            <p className="text-xs text-slate-500">
              開啟後系統會定期檢查下方啟用的產品，偵測到新版本時記錄於「產品版本」並以全域 Teams／Email 通知。
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} className="sr-only peer" />
            <div className={`${toggleCls} peer-checked:bg-emerald-600`}></div>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 uppercase">檢查頻率 Frequency</label>
            <select
              value={config.intervalMinutes}
              onChange={(e) => setConfig({ ...config, intervalMinutes: Number(e.target.value) })}
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 font-bold focus:outline-none focus:border-emerald-500 shadow-2xs"
            >
              <option value={60}>每 1 小時</option>
              <option value={360}>每 6 小時</option>
              <option value={720}>每 12 小時</option>
              <option value={1440}>每 24 小時 / 每日（預設推薦）</option>
              <option value={10080}>每 7 天 / 每週</option>
            </select>
          </div>
        </div>

        <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1 font-mono">
            <div className="text-emerald-900 font-bold flex items-center space-x-1.5">
              <Clock className="w-4 h-4 text-emerald-600" />
              <span>上次檢查時間: {config.lastRunAt ? fmt(config.lastRunAt) : '尚未執行'}</span>
            </div>
            <div className="text-emerald-800 font-medium flex items-center space-x-1.5">
              <Calendar className="w-4 h-4 text-emerald-600" />
              <span>下一次預計檢查時間: {config.nextRunAt ? fmt(config.nextRunAt) : '計算中'}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => runCheck('/api/system/version-monitor/check-all', null)}
            disabled={checkingAll}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm disabled:opacity-50 shrink-0"
          >
            <Play className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
            <span>{checkingAll ? '檢查中...' : '🚀 立即檢查所有產品'}</span>
          </button>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              <span>Teams Webhook（全域）</span>
            </span>
            <div className="flex items-center space-x-3">
              <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 cursor-pointer">
                <span>啟用 Teams 通知</span>
                <span className="relative inline-flex items-center">
                  <input type="checkbox" checked={config.teamsEnabled} onChange={(e) => setConfig({ ...config, teamsEnabled: e.target.checked })} className="sr-only peer" />
                  <div className={`${toggleCls} peer-checked:bg-indigo-600`}></div>
                </span>
              </label>
              <button
                type="button"
                onClick={testTeams}
                disabled={testingTeams || !config.teamsWebhookUrl}
                className="px-3 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center space-x-1 border border-indigo-200 disabled:opacity-40"
              >
                <Send className={`w-3 h-3 ${testingTeams ? 'animate-bounce' : ''}`} />
                <span>{testingTeams ? '推播中...' : '測試 Teams Webhook'}</span>
              </button>
            </div>
          </div>
          <label className="block text-[11px] font-bold text-slate-600">Webhook URL</label>
          <input
            type="url"
            value={config.teamsWebhookUrl}
            onChange={(e) => setConfig({ ...config, teamsWebhookUrl: e.target.value })}
            placeholder="https://company.webhook.office.com/webhookb2/..."
            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500 shadow-2xs"
          />
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
              <Mail className="w-4 h-4 text-blue-600" />
              <span>Email 通知收件人（全域）</span>
            </span>
            <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 cursor-pointer">
              <span>啟用 Email 通知</span>
              <span className="relative inline-flex items-center">
                <input type="checkbox" checked={config.emailEnabled} onChange={(e) => setConfig({ ...config, emailEnabled: e.target.checked })} className="sr-only peer" />
                <div className={`${toggleCls} peer-checked:bg-blue-600`}></div>
              </span>
            </label>
          </div>
          {config.emailEnabled &&
            (usersWithEmail.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                目前「使用者清單」中沒有任何使用者填寫 Email，請先至「組織與使用者管理」設定 Email 後再回來勾選收件人。
              </p>
            ) : (
              <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
                {usersWithEmail.map((u) => {
                  const checked = config.emailRecipientIds.includes(u.id);
                  return (
                    <label key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-700 cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            emailRecipientIds: e.target.checked
                              ? [...config.emailRecipientIds, u.id]
                              : config.emailRecipientIds.filter((id) => id !== u.id),
                          })
                        }
                        className="rounded border-slate-300"
                      />
                      <span className="font-bold">{u.name}</span>
                      <span className="text-slate-400">&lt;{u.email}&gt;</span>
                    </label>
                  );
                })}
              </div>
            ))}
        </div>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center space-x-2 shadow-md disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? '儲存中...' : '儲存產品版本監控設定'}</span>
          </button>
        </div>
      </form>

      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">監控中的產品</h3>
            <p className="text-[11px] text-slate-500">
              每個產品各自設定「版本從哪裡取得」；常見產品已內建，未設定來源的產品不會被檢查，也不算錯誤。
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 font-bold text-slate-700">
              <option value="all">全部 ({products.length})</option>
              <option value="none">未設定來源 ({counts.none})</option>
              <option value="error">錯誤 ({counts.error})</option>
              <option value="ok">正常 ({counts.ok})</option>
            </select>
            <button
              type="button"
              onClick={suggestAll}
              disabled={suggesting || counts.none === 0}
              className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold inline-flex items-center space-x-1 disabled:opacity-40"
            >
              <Sparkles className={`w-3.5 h-3.5 ${suggesting ? 'animate-pulse' : ''}`} />
              <span>{suggesting ? '探測中…' : '自動建議來源'}</span>
            </button>
          </div>
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-2xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-extrabold border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">監控</th>
                <th className="px-4 py-2.5">產品</th>
                <th className="px-4 py-2.5">版本來源</th>
                <th className="px-4 py-2.5">最近偵測到</th>
                <th className="px-4 py-2.5">最後檢查</th>
                <th className="px-4 py-2.5">狀態</th>
                <th className="px-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {shown.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-slate-400">{products.length === 0 ? '尚無產品，請先於「產品管理」新增' : '沒有符合篩選條件的產品'}</td></tr>
              )}
              {shown.map((p) => {
                const hint = suggestions[p.id]?.[0];
                return (
                  <tr key={p.id} className="align-top">
                    <td className="px-4 py-2.5">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" checked={p.enabled} onChange={(e) => toggleProduct(p, e.target.checked)} className="sr-only peer" />
                        <div className={`${toggleCls} peer-checked:bg-emerald-600`}></div>
                      </label>
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{p.name}</td>
                    <td className="px-4 py-2.5">
                      {p.source ? (
                        <>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">{p.source.label}</span>
                          {p.source.summary && <span className="text-slate-500"> {p.source.summary}</span>}
                          {p.source.builtin && <span className="ml-1 text-[10px] text-slate-400">（內建）</span>}
                        </>
                      ) : (
                        <span className="text-slate-400">— 未設定</span>
                      )}
                      {hint && (
                        <div className="mt-1 text-[11px] text-amber-700">
                          ✨ 建議：{hint.reason}（
                          <button type="button" onClick={() => setDialog({ product: p, initial: hint.config })} className="underline font-bold">套用並預覽</button>）
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {p.lastDetectedVersion ? (
                        <>
                          <span className="font-mono font-bold text-blue-700">{p.lastDetectedVersion}</span>
                          <span className="text-slate-400"> · {fmt(p.lastDetectedAt)}</span>
                        </>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{p.status === 'none' ? '—' : fmt(p.lastCheckedAt)}</td>
                    <td className="px-4 py-2.5 font-bold">
                      {p.status === 'none' && <span className="text-slate-500">○ 未設定來源</span>}
                      {p.status === 'pending' && <span className="text-slate-500">◌ 尚未檢查</span>}
                      {p.status === 'ok' && <span className="text-emerald-600">● 正常</span>}
                      {p.status === 'error' && (
                        <span className="text-rose-600">
                          ● 錯誤
                          {p.lastError && <div className="font-normal text-[11px] text-rose-500">{p.lastError}</div>}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => setDialog({ product: p })}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${p.status === 'none' ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700' : p.status === 'error' ? 'border-rose-300 text-rose-700 hover:bg-rose-50' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}
                      >
                        {p.status === 'none' ? '設定來源' : '來源設定'}
                      </button>
                      {p.status !== 'none' && (
                        <button
                          type="button"
                          onClick={() => runCheck(`/api/system/version-monitor/products/${encodeURIComponent(p.id)}/check`, p.id)}
                          disabled={checkingId === p.id}
                          className="px-2.5 py-1 rounded-lg text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 inline-flex items-center space-x-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${checkingId === p.id ? 'animate-spin' : ''}`} />
                          <span>{checkingId === p.id ? '檢查中…' : '檢查'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {dialog && (
        <VersionSourceDialog
          product={dialog.product}
          meta={meta}
          initial={dialog.initial}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setSuggestions((prev) => {
              const { [dialog.product.id]: _drop, ...rest } = prev;
              return rest;
            });
            loadProducts();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
};
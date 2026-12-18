import React, { useState } from 'react';
import { X, FlaskConical, CheckCircle2, AlertCircle } from 'lucide-react';
import { VersionMonitorProduct, VersionSourceConfig, VersionSourceEntry, VersionSourceMeta } from '../types';

const jsonHeaders = { 'Content-Type': 'application/json' };
const CUSTOM = 'custom';

interface Props {
  product: VersionMonitorProduct;
  meta: VersionSourceMeta;
  initial?: VersionSourceConfig | null;
  onClose: () => void;
  onSaved: () => void;
}

export const VersionSourceDialog: React.FC<Props> = ({ product, meta, initial, onClose, onSaved }) => {
  const start = initial || (product.source ? { type: product.source.type, params: product.source.params } : null);
  const [type, setType] = useState<string>(start?.type || meta.generic[0]?.id || CUSTOM);
  const [params, setParams] = useState<Record<string, string>>(start?.params || {});
  const [preview, setPreview] = useState<{ ok: boolean; text?: string; entries?: VersionSourceEntry[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const generic = meta.generic.find((g) => g.id === type);
  const setParam = (key: string, value: string) => {
    setParams((p) => ({ ...p, [key]: value }));
    setPreview(null);
  };
  const changeType = (next: string) => {
    setType(next);
    setParams(next === CUSTOM ? { program: meta.customs[0]?.id || '' } : {});
    setPreview(null);
  };
  const body = () => JSON.stringify({ type, params });

  const test = async () => {
    setBusy(true);
    setPreview(null);
    try {
      const res = await fetch('/api/system/version-monitor/source/test', { method: 'POST', headers: jsonHeaders, body: body() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setPreview({ ok: false, text: data.error || `HTTP ${res.status}` });
      else setPreview({ ok: true, entries: data.entries || [] });
    } catch (err: any) {
      setPreview({ ok: false, text: err?.message || '無法連線至後端' });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/system/version-monitor/products/${encodeURIComponent(product.id)}/source`, { method: 'PUT', headers: jsonHeaders, body: body() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPreview({ ok: false, text: data.error || `HTTP ${res.status}` });
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      await fetch(`/api/system/version-monitor/products/${encodeURIComponent(product.id)}/source`, { method: 'DELETE' });
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-500';
  const custom = meta.customs.find((c) => c.id === params.program);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] overflow-auto">
        <div className="p-5 border-b border-slate-100 flex items-start justify-between">
          <div>
            <h3 className="font-bold text-sm text-slate-900">🧭 版本來源設定 — {product.name}</h3>
            <p className="text-[11px] text-slate-500">選擇取得方式 → 填參數 → 「測試來源」確認解析結果 → 儲存。</p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">取得方式</label>
            <select value={type} onChange={(e) => changeType(e.target.value)} className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-900">
              {meta.generic.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              <option value={CUSTOM}>專屬程式（特例產品，由開發者撰寫）</option>
            </select>
            {generic && <p className="text-[11px] text-slate-500 mt-1">{generic.description}</p>}
            {meta.generic.length === 0 && (
              <p className="text-[11px] text-rose-600 font-bold mt-1">
                無法載入通用來源清單（GET /api/system/version-monitor/sources/meta 失敗）。通常是後端尚未重啟為新版，請重啟 sentinel-backend 後重新整理頁面。
              </p>
            )}
          </div>

          {type === CUSTOM ? (
            <div className="space-y-1.5">
              <label className="block font-bold text-slate-700">專屬程式</label>
              {meta.customs.length === 0 ? (
                <p className="text-[11px] text-slate-500">目前沒有已註冊的專屬程式。</p>
              ) : (
                <select value={params.program || ''} onChange={(e) => setParam('program', e.target.value)} className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-900">
                  {meta.customs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              )}
              <p className="text-[11px] text-slate-500">
                {custom?.description ? `${custom.description}　` : ''}專屬程式自行處理來源網址、解析、LTS 與防誤判，無需填寫參數；遇到特例產品時由開發者新增程式，註冊後即會出現在此清單。
              </p>
            </div>
          ) : (
            generic?.params.map((p) => (
              <div key={p.key} className="space-y-1">
                <label className="block font-bold text-slate-700">{p.label}{p.required && <span className="text-rose-500"> *</span>}</label>
                {p.options.length > 0 ? (
                  <select value={params[p.key] || ''} onChange={(e) => setParam(p.key, e.target.value)} className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900">
                    <option value="">請選擇</option>
                    {p.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input value={params[p.key] || ''} onChange={(e) => setParam(p.key, e.target.value)} placeholder={p.placeholder} className={inputCls} />
                )}
              </div>
            ))
          )}

          <div className="space-y-1">
            <label className="block font-bold text-slate-700">單輪新增上限（防誤判，預設 20）</label>
            <input type="number" min={1} value={params.maxNew || ''} onChange={(e) => setParam('maxNew', e.target.value)} placeholder="20" className={inputCls} />
            <p className="text-[11px] text-slate-500">單次檢查新增的版本數超過上限，或最新版本低於已知版本的主版本號時，該輪會中止，不寫入也不通知。</p>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={test} disabled={busy} className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold flex items-center space-x-1.5 disabled:opacity-50">
              <FlaskConical className={`w-3.5 h-3.5 ${busy ? 'animate-pulse' : ''}`} />
              <span>{busy ? '處理中…' : '測試來源'}</span>
            </button>
            <span className="text-[11px] text-slate-500">即時抓取並預覽，不寫入事件、不通知。</span>
          </div>

          {preview && !preview.ok && (
            <div className="flex items-start gap-1.5 border border-rose-200 bg-rose-50 text-rose-800 rounded-xl p-3 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" /><span>{preview.text}</span>
            </div>
          )}
          {preview?.ok && (
            <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-3 space-y-1.5">
              <div className="font-bold text-emerald-800 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />抓取成功，解析到 {preview.entries?.length} 條版本線</div>
              <table className="w-full text-[11px] bg-white rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 text-left">
                  <tr><th className="px-2 py-1">版本線</th><th className="px-2 py-1">最新版本</th><th className="px-2 py-1">通道</th><th className="px-2 py-1">發布日期</th></tr>
                </thead>
                <tbody className="divide-y">
                  {preview.entries?.map((e) => (
                    <tr key={e.version}>
                      <td className="px-2 py-1">{e.versionLine}</td>
                      <td className="px-2 py-1 font-mono">{e.version}</td>
                      <td className="px-2 py-1">{e.channel}</td>
                      <td className="px-2 py-1">{e.releaseDate ? e.releaseDate.slice(0, 10) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="text-[11px] text-slate-500">儲存後的下一次檢查會以這些版本建立「初始基準」，不會發出通知。</div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-100 flex items-center justify-between">
          <div>
            {product.source && !product.source.builtin && (
              <button type="button" onClick={reset} disabled={busy} className="text-[11px] font-bold text-slate-500 hover:text-rose-600 underline">移除設定（還原為內建預設／未設定）</button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-xs text-slate-700">取消</button>
            <button type="button" onClick={save} disabled={busy} className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs disabled:opacity-50">儲存來源</button>
          </div>
        </div>
      </div>
    </div>
  );
};

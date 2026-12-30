import React, { useEffect, useMemo, useRef, useState } from 'react';
import { History, ExternalLink, Settings, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { ProductVersionEvent } from '../types';

export const VERSION_FEED_SEEN_KEY = 'sentinelcve.versionFeed.lastSeen';

interface VersionFeedProps {
  events: ProductVersionEvent[];
  lastRunAt?: string;
  isAdmin: boolean;
  onGoSystem: () => void;
  onVisited: () => void;
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—');
const fmtDate = (s?: string) => (s ? s.slice(0, 10).replace(/-/g, '/') : '—');

type SortKey = 'detectedAt' | 'product' | 'version' | 'line' | 'releaseDate' | 'link' | 'affected';

const versionParts = (v?: string) => (v || '').replace(/^v/i, '').split(/[.\-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
const cmpVersion = (a?: string, b?: string) => {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

export const VersionFeed: React.FC<VersionFeedProps> = ({ events, lastRunAt, isAdmin, onGoSystem, onVisited }) => {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const toggleSort = (key: SortKey) =>
    setSort((s) => (s && s.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }));
  const sortIcon = (key: SortKey) =>
    !sort || sort.key !== key ? <ArrowUpDown className="w-3 h-3 text-slate-300" />
      : sort.dir === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600" /> : <ArrowDown className="w-3 h-3 text-blue-600" />;
  const prevSeen = useRef<number>(Number(localStorage.getItem(VERSION_FEED_SEEN_KEY) || 0));
  const [fProduct, setFProduct] = useState('');
  const [fProject, setFProject] = useState('');
  const [fChannel, setFChannel] = useState('');
  const [fDays, setFDays] = useState('');
  const [fBehind, setFBehind] = useState(false);
  const [fQuery, setFQuery] = useState('');
  const [fHistory, setFHistory] = useState(false);

  // 每個「產品 + 版本線」只保留版本最大的一筆(無版本線者不分組)
  const latestIds = useMemo(() => {
    const best = new Map<string, ProductVersionEvent>();
    const ids = new Set<string>();
    events.forEach((e) => {
      if (!e.versionLine) { ids.add(e.id); return; }
      const k = `${e.productId}::${e.versionLine}`;
      const cur = best.get(k);
      if (!cur || cmpVersion(e.version, cur.version) > 0) best.set(k, e);
    });
    best.forEach((e) => ids.add(e.id));
    return ids;
  }, [events]);

  useEffect(() => {
    localStorage.setItem(VERSION_FEED_SEEN_KEY, String(Date.now()));
    onVisited();
  }, []);

  const products = useMemo(() => [...new Set(events.map((e) => e.productName))].sort(), [events]);
  const projects = useMemo(
    () => [...new Set(events.flatMap((e) => e.affectedProjects.map((a) => a.projectName)))].sort(),
    [events],
  );

  const rows = useMemo(() => {
    const now = Date.now();
    const filtered = events.filter((e) => {
      if (!fHistory && !latestIds.has(e.id)) return false;
      if (fProduct && e.productName !== fProduct) return false;
      if (fProject && !e.affectedProjects.some((a) => a.projectName === fProject)) return false;
      if (fChannel && (e.channel || 'Stable') !== fChannel) return false;
      if (fDays && now - new Date(e.detectedAt).getTime() > Number(fDays) * 86400000) return false;
      if (fBehind && e.affectedProjects.length === 0) return false;
      if (fQuery && !e.version.toLowerCase().includes(fQuery.trim().toLowerCase())) return false;
      return true;
    });
    if (!sort) return filtered;
    const empty = (e: ProductVersionEvent): boolean =>
      (sort.key === 'releaseDate' && !e.releaseDate) || (sort.key === 'line' && !e.versionLine);
    const cmp = (a: ProductVersionEvent, b: ProductVersionEvent): number => {
      switch (sort.key) {
        case 'detectedAt': return new Date(a.detectedAt).getTime() - new Date(b.detectedAt).getTime();
        case 'product': return a.productName.localeCompare(b.productName);
        case 'version': return cmpVersion(a.version, b.version);
        case 'line': return cmpVersion(a.versionLine, b.versionLine) || (a.channel || 'Stable').localeCompare(b.channel || 'Stable');
        case 'releaseDate': return (a.releaseDate || '').localeCompare(b.releaseDate || '');
        case 'link': return Number(!!a.sourceUrl) - Number(!!b.sourceUrl);
        case 'affected': return a.affectedProjects.length - b.affectedProjects.length;
      }
    };
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const ea = empty(a);
      const eb = empty(b);
      if (ea !== eb) return ea ? 1 : -1;
      return sign * cmp(a, b);
    });
  }, [events, fProduct, fProject, fChannel, fDays, fBehind, fQuery, sort, fHistory, latestIds]);

  const selectCls = 'border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold bg-white';

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
              <History className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              產品版本 (Product Versions)
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            系統自動監控各產品，每偵測到新版本即留下一筆紀錄。同一產品的多條 LTS／一般版本線各自獨立記錄。
            {!isAdmin && '（僅供檢視，監控設定由管理員維護）'}
          </p>
        </div>
        <div className="text-xs text-slate-500 md:text-right shrink-0">
          最後檢查：{fmt(lastRunAt)}
          {isAdmin && (
            <button onClick={onGoSystem} className="ml-3 inline-flex items-center gap-1 text-blue-600 font-bold hover:underline">
              <Settings className="w-3.5 h-3.5" />前往系統管理設定
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center space-x-2">
            <History className="w-5 h-5 text-blue-600" />
            <span>版本發布紀錄 (Version Release Feed)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">依偵測時間排序，可依產品、專案、版本線類型與時間篩選。</p>
        </div>
        <div className="p-3 flex flex-wrap gap-2 items-center rounded-2xl bg-slate-50 border border-slate-200">
        <select value={fProduct} onChange={(e) => setFProduct(e.target.value)} className={selectCls}>
          <option value="">全部產品</option>
          {products.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={fProject} onChange={(e) => setFProject(e.target.value)} className={selectCls}>
          <option value="">全部專案</option>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={fChannel} onChange={(e) => setFChannel(e.target.value)} className={selectCls}>
          <option value="">全部版本線類型</option>
          <option value="LTS">LTS</option>
          <option value="Stable">Stable</option>
        </select>
        <select value={fDays} onChange={(e) => setFDays(e.target.value)} className={selectCls}>
          <option value="">全部時間</option>
          <option value="7">近 7 天</option>
          <option value="30">近 30 天</option>
          <option value="90">近 90 天</option>
        </select>
        <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
          <input type="checkbox" checked={fBehind} onChange={(e) => setFBehind(e.target.checked)} /> 只看有專案落後的
        </label>
        <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
          <input type="checkbox" checked={fHistory} onChange={(e) => setFHistory(e.target.checked)} /> 顯示歷史版本
        </label>
        <input
          value={fQuery}
          onChange={(e) => setFQuery(e.target.value)}
          placeholder="搜尋版本號"
          className="border border-slate-300 rounded-xl px-3 py-2 text-xs w-36"
        />
        <span className="ml-auto text-xs text-slate-500">共 {rows.length} 筆</span>
      </div>

        <div className="overflow-x-auto border border-slate-200 rounded-2xl">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600 font-extrabold border-b border-slate-200">
            <tr>
              {([
                ['detectedAt', '偵測時間', 'text-left'],
                ['product', '產品', 'text-left'],
                ['version', '新版本', 'text-left'],
                ['line', '版本線', 'text-center'],
                ['releaseDate', '發布日期', 'text-center'],
                ['link', '官方連結', 'text-left'],
                ['affected', '影響專案（目前套用版本 → 新版本）', 'text-left'],
              ] as [SortKey, string, string][]).map(([key, label, align]) => (
                <th key={key} onClick={() => toggleSort(key)} className={`p-2 ${align} cursor-pointer select-none hover:bg-slate-100`}>
                  <span className={`inline-flex items-center gap-1 ${align === 'text-center' ? 'justify-center' : ''}`}>{label}{sortIcon(key)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.length === 0 && (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">沒有符合條件的版本紀錄</td></tr>
            )}
            {rows.map((e) => {
              const isNew = !e.baseline && new Date(e.detectedAt).getTime() > prevSeen.current;
              return (
                <tr key={e.id} className="align-top hover:bg-slate-50/70">
                  <td className="p-2 whitespace-nowrap text-slate-600">{fmt(e.detectedAt)}</td>
                  <td className="p-2 font-bold text-slate-900">{e.productName}</td>
                  <td className="p-2 font-mono font-bold text-blue-700 whitespace-nowrap">
                    {e.version}
                    {isNew && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-extrabold">NEW</span>}
                    {e.baseline && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">初始基準</span>}
                  </td>
                  <td className="p-2 text-center whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${e.channel === 'LTS' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
                      {e.versionLine || '—'} {e.channel || 'Stable'}
                    </span>
                  </td>
                  <td className="p-2 text-center text-slate-600 whitespace-nowrap">{fmtDate(e.releaseDate)}</td>
                  <td className="p-2">
                    {e.sourceUrl ? (
                      <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                        <ExternalLink className="w-3 h-3" />官方資訊
                      </a>
                    ) : '—'}
                  </td>
                  <td className="p-2">
                    {e.affectedProjects.length === 0 ? (
                      <span className="text-slate-300">—</span>
                    ) : (
                      <ul className="space-y-0.5">
                        {e.affectedProjects.map((a, i) => (
                          <li key={i} className="text-slate-700">
                            <span className="font-bold">{a.projectName}</span>
                            {a.environment ? <span className="text-slate-400">（{a.environment}）</span> : null}
                            <span className="font-mono text-slate-500"> {a.targetVersion} → </span>
                            <span className="font-mono font-bold text-blue-700">{e.version}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>
    </div>
  );
};

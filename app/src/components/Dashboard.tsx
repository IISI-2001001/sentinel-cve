import React from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  Activity,
  Database,
  RefreshCw,
  ArrowUpRight,
  Clock,
  Zap,
  Server,
  CheckCircle,
  AlertCircle,
  FolderKanban,
  Layers,
} from 'lucide-react';
import { MonitoredProduct, CVEItem, AlertNotification, Project } from '../types';

interface DashboardProps {
  products: MonitoredProduct[];
  cves: CVEItem[];
  notifications: AlertNotification[];
  projects: Project[];
  onSelectCve: (cveId: string) => void;
  onNavigateTab: (tab: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  products,
  notifications,
  projects,
  onSelectCve,
  onNavigateTab,
}) => {
  const activeAlerts = notifications.filter((n) => n.status !== 'RESOLVED');
  // 只統計專案綁定產品實際掃描到的 CVE（依 id 去重），與專案頁的弱點列表一致，不含全域資料庫中未被專案使用的 CVE
  const cves = React.useMemo(() => {
    const merged = new Map<string, CVEItem>();
    projects.forEach((p) =>
      (p.productBindings || []).forEach((b) =>
        (b.cves || []).forEach((c) => {
          if (!merged.has(c.id)) merged.set(c.id, c);
        })
      )
    );
    return Array.from(merged.values()).sort((a, b) => (b.publishedDate || '').localeCompare(a.publishedDate || ''));
  }, [projects]);
  const criticalCount = cves.filter((c) => c.cvss.severity === 'CRITICAL').length;
  const highCount = cves.filter((c) => c.cvss.severity === 'HIGH').length;
  const mediumCount = cves.filter((c) => c.cvss.severity === 'MEDIUM').length;
  const lowCount = cves.filter((c) => c.cvss.severity === 'LOW').length;
  const cisaKevCount = cves.filter((c) => c.cisaKev).length;
  const totalCves = cves.length;
  const uniqueProductCount = new Set(projects.flatMap((p) => p.productIds || [])).size;

  type BindingRow = {
    key: string;
    projectName: string;
    environment: string;
    productName: string;
    version: string;
    scanned: boolean;
    cveCount: number;
    criticalHigh: number;
    kev: number;
    lastScannedAt?: string;
    cves: CVEItem[];
  };

  // 每個綁定（專案 × 環境 × 產品版本）一列；未掃描不顯示 0，避免誤以為安全
  const bindingRows = React.useMemo<BindingRow[]>(() => {
    const rows: BindingRow[] = [];
    projects.forEach((p) =>
      (p.productBindings || []).forEach((b, i) => {
        const list = b.cves || [];
        rows.push({
          key: `${p.id}-${b.productId}-${b.environment || ''}-${i}`,
          projectName: p.name,
          environment: b.environment || '-',
          productName: b.productName,
          version: b.targetVersion || '未設定',
          scanned: !!b.lastScannedAt,
          cveCount: list.length,
          criticalHigh: list.filter((c) => c.cvss?.severity === 'CRITICAL' || c.cvss?.severity === 'HIGH').length,
          kev: list.filter((c) => c.cisaKev).length,
          lastScannedAt: b.lastScannedAt,
          cves: list,
        });
      })
    );
    return rows.sort(
      (a, b) =>
        b.kev - a.kev ||
        b.criticalHigh - a.criticalHigh ||
        b.cveCount - a.cveCount ||
        a.projectName.localeCompare(b.projectName)
    );
  }, [projects]);
  const [expandedRow, setExpandedRow] = React.useState<string | null>(null);
  const [showAllRows, setShowAllRows] = React.useState(false);

  const cveBadge = (r: BindingRow) => {
    if (!r.scanned) {
      return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200">尚未掃描</span>;
    }
    if (r.cveCount === 0) {
      return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">未發現已知漏洞</span>;
    }
    return (
      <span
        className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
          r.criticalHigh > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-orange-50 text-orange-700 border-orange-200'
        }`}
      >
        {r.cveCount} 個 CVE{r.criticalHigh > 0 ? `（嚴重/高 ${r.criticalHigh}）` : ''}
      </span>
    );
  };

  const kevBadge = (r: BindingRow) =>
    r.scanned && r.kev > 0 ? (
      <span className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">KEV {r.kev}</span>
    ) : (
      <span className="text-slate-300">—</span>
    );

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white p-6 sm:p-8 shadow-lg border border-slate-200">
        <div className="absolute top-0 right-0 -mt-12 -mr-12 w-96 h-96 bg-blue-400/20 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-blue-200 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>SOC 全時自動防護運作中</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">企業資安資產與 CVE 漏洞即時監控中心</h1>
            <p className="text-slate-200 text-sm leading-relaxed lg:whitespace-nowrap">
              SentinelCVE 自動追蹤科技堆棧資產、整合 NIST NVD v2.0 與 CISA KEV 官方資料庫，提供弱點比對、風險提醒與通報流程追蹤。
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-bold text-slate-700 flex items-center space-x-2">
          <FolderKanban className="w-4 h-4 text-blue-600" />
          <span>專案管理總覽指標</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
            <div className="text-xs text-slate-500 font-semibold mb-1 flex items-center justify-between">
              <span>專案總數</span>
              <FolderKanban className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-black text-slate-900">{projects.length} 個專案</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
            <div className="text-xs text-slate-500 font-semibold mb-1 flex items-center justify-between">
              <span>產品使用總數</span>
              <Layers className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-black text-indigo-600">{uniqueProductCount} 項產品</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">待處置威脅警報</span>
            <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl">
              <ShieldAlert className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-extrabold text-rose-600">{activeAlerts.length}</span>
            <span className="text-xs text-slate-500 font-mono">則未關閉警報</span>
            <span className="text-xs text-rose-600 font-semibold">· Critical 危機: {activeAlerts.filter((a) => a.severity === 'CRITICAL').length}</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">CISA KEV 在野攻擊</span>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-amber-600">{cisaKevCount}</span>
            <span className="text-xs text-slate-500 font-mono">項確定遭利用</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">CVE 分析數</span>
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
              <Database className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-extrabold text-slate-900">{totalCves}</span>
            <span className="text-xs text-slate-500 font-mono">條紀錄</span>
            <span className="text-xs text-slate-600 font-semibold">· Critical / High: {criticalCount + highCount} 項</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center space-x-2">
              <Activity className="w-4 h-4 text-blue-600" />
              <span>CVSS 風險等級分佈</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono">Total {totalCves}</span>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-rose-700 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span>CRITICAL 極高風險 (CVSS 9.0-10.0)</span>
                </span>
                <span className="text-slate-800 font-mono">{criticalCount}</span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-rose-500 h-full rounded-full transition-all duration-500" style={{ width: `${totalCves > 0 ? (criticalCount / totalCves) * 100 : 0}%` }} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-amber-700 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>HIGH 高風險 (CVSS 7.0-8.9)</span>
                </span>
                <span className="text-slate-800 font-mono">{highCount}</span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-amber-500 h-full rounded-full transition-all duration-500" style={{ width: `${totalCves > 0 ? (highCount / totalCves) * 100 : 0}%` }} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-yellow-700 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-yellow-500" />
                  <span>MEDIUM 中度風險 (CVSS 4.0-6.9)</span>
                </span>
                <span className="text-slate-800 font-mono">{mediumCount}</span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-yellow-500 h-full rounded-full transition-all duration-500" style={{ width: `${totalCves > 0 ? (mediumCount / totalCves) * 100 : 0}%` }} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-700 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>LOW 低風險 (CVSS 0.1-3.9)</span>
                </span>
                <span className="text-slate-800 font-mono">{lowCount}</span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-emerald-500 h-full rounded-full transition-all duration-500" style={{ width: `${totalCves > 0 ? (lowCount / totalCves) * 100 : 0}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2">
          <div className="h-full bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center space-x-2">
                <Server className="w-4 h-4 text-blue-600" />
                <span>重點監控資產狀態</span>
              </h2>
              <button
                onClick={() => onNavigateTab('projects')}
                className="text-xs text-blue-600 hover:underline flex items-center space-x-1 font-medium"
              >
                <span>前往專案管理</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bindingRows.length === 0 && <p className="text-xs text-slate-500">尚無專案綁定產品</p>}
              {bindingRows.slice(0, 6).map((r) => (
                <div
                  key={r.key}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {r.productName} <span className="font-mono text-slate-600">{r.version}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {r.projectName} · {r.environment}
                    </p>
                  </div>
                  <div className="text-right space-y-1 shrink-0">
                    <div>{cveBadge(r)}</div>
                    <div>{kevBadge(r)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center space-x-2">
                <Database className="w-4 h-4 text-blue-600" />
                <span>專案產品版本清單</span>
              </h2>
              <button
                onClick={() => onNavigateTab('projects')}
                className="text-xs text-blue-600 hover:underline flex items-center space-x-1 font-medium"
              >
                <span>進入專案查看弱點 &rarr;</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-100">
                    <th className="py-2 pr-3 font-semibold">專案</th>
                    <th className="py-2 pr-3 font-semibold">環境</th>
                    <th className="py-2 pr-3 font-semibold">產品 / 版本</th>
                    <th className="py-2 pr-3 font-semibold">CVE 狀況</th>
                    <th className="py-2 pr-3 font-semibold">CISA KEV</th>
                    <th className="py-2 font-semibold">最近掃描</th>
                  </tr>
                </thead>
                <tbody>
                  {(showAllRows ? bindingRows : bindingRows.slice(0, 8)).map((r) => (
                    <React.Fragment key={r.key}>
                      <tr
                        onClick={() => r.cveCount > 0 && setExpandedRow(expandedRow === r.key ? null : r.key)}
                        className={`border-b border-slate-50 ${r.cveCount > 0 ? 'cursor-pointer hover:bg-blue-50/30' : ''}`}
                      >
                        <td className="py-2 pr-3 font-medium text-slate-800">{r.projectName}</td>
                        <td className="py-2 pr-3 text-slate-600">{r.environment}</td>
                        <td className="py-2 pr-3 text-slate-800">
                          {r.productName} <span className="font-mono text-slate-500">{r.version}</span>
                        </td>
                        <td className="py-2 pr-3">{cveBadge(r)}</td>
                        <td className="py-2 pr-3">{kevBadge(r)}</td>
                        <td className="py-2 text-slate-500">{r.lastScannedAt ? new Date(r.lastScannedAt).toLocaleString() : '—'}</td>
                      </tr>
                      {expandedRow === r.key && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="p-3">
                            <div className="flex flex-wrap gap-2">
                              {r.cves.map((cve) => (
                                <button
                                  key={cve.id}
                                  onClick={() => onSelectCve(cve.id)}
                                  className="px-2 py-1 rounded border border-slate-200 bg-white hover:border-blue-300 font-mono text-[11px] text-blue-600"
                                >
                                  {cve.id} · {cve.cvss?.baseScore} {cve.cvss?.severity}
                                  {cve.cisaKev ? ' · KEV' : ''}
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
              {bindingRows.length > 8 && (
                <button onClick={() => setShowAllRows(!showAllRows)} className="mt-3 text-xs text-blue-600 hover:underline font-medium">
                  {showAllRows ? '收合' : `展開全部（${bindingRows.length}）`}
                </button>
              )}
            </div>
          </div>
    </div>
  );
};

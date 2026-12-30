import React, { useState, useEffect } from 'react';
import {
  FolderKanban,
  Plus,
  UserCheck,
  ShieldAlert,
  Boxes,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  Trash2,
  Send,
  Sliders,
  X,
  Search,
  Building2,
  Zap,
  Clock,
  ExternalLink,
  ChevronRight,
  Server,
  Lock,
  FileText,
  RefreshCw,
  Filter,
  Bell,
  MessageSquare,
  ArrowLeft,
  Check,
  Layers,
  ShieldCheck,
  AlertCircle,
  Calendar,
  Hash,
  Tag,
  CheckSquare,
  User,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Mail,
} from 'lucide-react';
import { Project, MonitoredProduct, EmailNotificationConfig, Ticket, TicketStatus, TicketPriority, TicketCveInfo, ActionStep, ProjectProductBinding, CVEItem, ProductVersionEvent, ProjectContact } from '../types';
import { CustomerContactFields, contactsOf, formatContact } from './CustomerContactFields';
import { TicketDetailModal } from './TicketDetailModal';

interface ProjectManagerProps {
  projects: Project[];
  products: MonitoredProduct[];
  emailConfig: EmailNotificationConfig;
  cves?: CVEItem[];
  onRefreshData: () => void;
  onSelectCve?: (cveId: string) => void;
}

export const ProjectManager: React.FC<ProjectManagerProps> = ({
  projects,
  products,
  emailConfig,
  cves: propsCves,
  onRefreshData,
  onSelectCve,
}) => {
  // Navigation level state: null = Level 1 (Summary List), Project = Level 2 (Project Detail & Settings)
  const [activeProjectDetail, setActiveProjectDetail] = useState<Project | null>(null);
  const [activeDetailSubTab, setActiveDetailSubTab] = useState<
    'general' | 'environments' | 'notifications' | 'products' | 'vulnerabilities'
  >('general');

  // "通知管道與頻率設定" tab: edits are held as a draft and only sent when 「儲存設定」 is pressed.
  type NotifyDraft = {
    cveNotifyEnabled: boolean;
    cveNotifyFrequency: string;
    teamsNotifyEnabled: boolean;
    teamsWebhookUrl: string;
    notifyEmail: boolean;
    notifyEmailRecipientIds: string[];
    notifyMinCvss: number;
    notifyCisaKevOnly: boolean;
  };
  const [notifyDraft, setNotifyDraft] = useState<NotifyDraft | null>(null);
  const [isSavingNotify, setIsSavingNotify] = useState(false);
  const [notifySaveNotice, setNotifySaveNotice] = useState<string | null>(null);
  useEffect(() => {
    setNotifyDraft(null);
    setNotifySaveNotice(null);
  }, [activeProjectDetail?.id]);

  // "使用產品清單" tab: environment filter (tabs generated from project's deploymentEnvironments) + table sorting
  const [productsEnvFilter, setProductsEnvFilter] = useState<string>('ALL');
  type ProductsSortKey = 'name' | 'version' | 'latestVersion' | 'environment' | 'cveCount' | 'lastScanned';
  const [productsSortKey, setProductsSortKey] = useState<ProductsSortKey | null>(null);
  const [productsSortDir, setProductsSortDir] = useState<'asc' | 'desc'>('asc');

  const toggleProductsSort = (key: ProductsSortKey) => {
    if (productsSortKey === key) {
      setProductsSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setProductsSortKey(key);
      setProductsSortDir('asc');
    }
  };

  const renderProductsSortIcon = (key: ProductsSortKey) => {
    if (productsSortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-300" />;
    }
    return productsSortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600" />
    );
  };


  // CVE List State
  const [versionEvents, setVersionEvents] = useState<ProductVersionEvent[]>([]);
  const [expandedHints, setExpandedHints] = useState<Record<string, boolean>>({});
  useEffect(() => {
    fetch('/api/version-events')
      .then((res) => res.json())
      .then((data) => Array.isArray(data?.events) && setVersionEvents(data.events))
      .catch((err) => console.warn('Failed to fetch version events:', err));
  }, []);

  const [allCves, setAllCves] = useState<CVEItem[]>(propsCves || []);

  useEffect(() => {
    if (propsCves && propsCves.length > 0) {
      setAllCves(propsCves);
    } else {
      fetch('/api/cves')
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) setAllCves(data);
        })
        .catch((err) => console.warn('Failed to fetch CVEs:', err));
    }
  }, [propsCves]);

  // Vulnerability Tab Search & Filter States
  const [vulnSearchTerm, setVulnSearchTerm] = useState('');
  const [vulnSeverityFilter, setVulnSeverityFilter] = useState<
    'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'CISA_KEV'
  >('ALL');

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [viewMode, setViewMode] = useState<'list' | 'card'>(() =>
    localStorage.getItem('prjViewMode') === 'card' ? 'card' : 'list'
  );
  const [pageSize, setPageSize] = useState<number>(() => {
    const n = Number(localStorage.getItem('prjPageSize'));
    return [20, 50, 100].includes(n) ? n : 20;
  });
  const [page, setPage] = useState(1);
  const [prjSort, setPrjSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [expandedPrj, setExpandedPrj] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedDept, pageSize]);

  // Org directory (departments / project managers) maintained in 系統管理與設定中心,
  // used to populate the dropdowns in the 新增/編輯專案 form.
  const [orgDepartments, setOrgDepartments] = useState<string[]>([]);
  const [orgUsers, setOrgUsers] = useState<{ id: string; name: string; email?: string }[]>([]);
  const orgProjectManagers = orgUsers.map((u) => u.name);

  useEffect(() => {
    fetch('/api/org-directory')
      .then((res) => res.json())
      .then((data) => {
        setOrgDepartments((data.departments || []).map((d: { name: string }) => d.name));
        setOrgUsers(data.projectManagers || []);
      })
      .catch((err) => console.warn('Failed to fetch org directory:', err));
  }, []);

  // Ticket States
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [ticketFilterStatus, setTicketFilterStatus] = useState<string>('ALL');
  const [manualNotifyKind, setManualNotifyKind] = useState<'CVE' | null>(null);
  const [editingTicket, setEditingTicket] = useState<Ticket | null>(null);
  const [resolvingTicket, setResolvingTicket] = useState<Ticket | null>(null);
  const [resolutionNoteInput, setResolutionNoteInput] = useState('');

  // Waive Ticket Modal State
  const [waivingTicket, setWaivingTicket] = useState<Ticket | null>(null);
  const [waiveReasonInput, setWaiveReasonInput] = useState('');
  const [waivedByInput, setWaivedByInput] = useState('');

  // Assign Ticket Modal State
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<{
    type: 'PRODUCT' | 'CVE';
    product?: MonitoredProduct;
    currentVer?: string;
    recommendedVer?: string;
    cve?: CVEItem;
  } | null>(null);

  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeEmail, setAssigneeEmail] = useState('');
  const [assigneeType, setAssigneeType] = useState<'OWNER' | 'CUSTOM'>('OWNER');
  const [assignSlaHours, setAssignSlaHours] = useState<number>(72);
  const [assignPriority, setAssignPriority] = useState<TicketPriority>('HIGH');
  const [assignCustomTitle, setAssignCustomTitle] = useState('');
  const [isCreatingTicket, setIsCreatingTicket] = useState(false);

  const openAssignProductModal = (product: MonitoredProduct, currentVer: string, recommendedVer: string) => {
    if (!activeProjectDetail) return;
    setAssignTarget({
      type: 'PRODUCT',
      product,
      currentVer,
      recommendedVer,
    });
    setAssigneeType('OWNER');
    setAssigneeName(activeProjectDetail.ownerName || '專案負責人');
    setAssigneeEmail('');
    setAssignPriority(product.detectedCveCount > 0 ? 'HIGH' : 'MEDIUM');
    setAssignSlaHours(72);
    setAssignCustomTitle(`[套件升級] ${product.name} 版本升級 (${currentVer} ➜ ${recommendedVer})`);
    setAssignModalOpen(true);
  };

  const openAssignCveModal = (cve: CVEItem) => {
    if (!activeProjectDetail) return;
    const severity = cve.cvss?.severity || 'HIGH';
    let defaultSla = 72;
    if (severity === 'CRITICAL') defaultSla = 24;
    else if (severity === 'HIGH') defaultSla = 72;
    else if (severity === 'MEDIUM') defaultSla = 168;
    else defaultSla = 360;

    setAssignTarget({
      type: 'CVE',
      cve,
    });
    setAssigneeType('OWNER');
    setAssigneeName(activeProjectDetail.ownerName || '專案負責人');
    setAssigneeEmail('');
    setAssignPriority(severity);
    setAssignSlaHours(defaultSla);
    setAssignCustomTitle(`[CVE 弱點處置] ${cve.id} - ${cve.productName} 漏洞修補`);
    setAssignModalOpen(true);
  };

  const handleConfirmAssignTicket = async () => {
    if (!activeProjectDetail || !assignTarget) return;
    setIsCreatingTicket(true);
    try {
      let affectedProducts: string[] = [];
      let cveCount = 1;
      let cveList: TicketCveInfo[] = [];
      let executiveSummary = '';
      let rootCauseAnalysis = '';
      let actionSteps: ActionStep[] = [];
      let mitigationPlan = '';
      let verificationMethod = '';

      if (assignTarget.type === 'PRODUCT' && assignTarget.product) {
        const p = assignTarget.product;
        affectedProducts = [p.name];
        cveCount = p.detectedCveCount || 1;
        executiveSummary = `專案【${activeProjectDetail.name}】套件「${p.name}」升級修補工單。建議將當前套用版本 (${assignTarget.currentVer}) 升級至安全版本 (${assignTarget.recommendedVer})，防範相關系統安全威脅。`;
        rootCauseAnalysis = `套件 ${p.name} 目前版本 (${assignTarget.currentVer}) 存在已知風險，建議執行版號升級以確保系統符合合規安全要求。`;
        actionSteps = [
          {
            stepNumber: 1,
            title: '環境備份與升級測試',
            detail: `於 Staging/Testing 環境預先測試 ${p.name} 由 ${assignTarget.currentVer} 升級至 ${assignTarget.recommendedVer} 之相容性。`,
            commandSnippet: `# 範例升級檢驗命令\ncheck-dependency-upgrade --package=${p.name} --target=${assignTarget.recommendedVer}`,
          },
          {
            stepNumber: 2,
            title: '生產環境版號套用',
            detail: `更新專案設定與部署檔案，將套件部署為 ${assignTarget.recommendedVer}。`,
          },
          {
            stepNumber: 3,
            title: '自動化 CVE 複測與狀態確認',
            detail: '觸發 SentinelCVE 重新掃描，確認升級後相關漏洞已解決並結案。',
          },
        ];
        mitigationPlan = `更新套件 ${p.name} 至版號 ${assignTarget.recommendedVer}，並配合存取控制原則減少攻擊面。`;
        verificationMethod = '重新執行 SentinelCVE 資產弱點掃描驗證。';
      } else if (assignTarget.type === 'CVE' && assignTarget.cve) {
        const cve = assignTarget.cve;
        affectedProducts = [cve.productName];
        cveCount = 1;
        cveList = [
          {
            cveId: cve.id,
            title: cve.title || cve.description.slice(0, 80),
            cvss: cve.cvss?.baseScore || 0,
            severity: cve.cvss?.severity || 'HIGH',
            cisaKev: Boolean(cve.cisaKev),
            productName: cve.productName,
          },
        ];
        executiveSummary = `專案【${activeProjectDetail.name}】資產 [${cve.productName}] 存在安全性漏洞 [${cve.id}] (CVSS ${cve.cvss?.baseScore || 0})，需指派專人執行安全處置。`;
        rootCauseAnalysis = cve.description || `受影響元件 ${cve.productName} 存在已知 CVE 弱點，可能遭受攻擊者未授權利用。`;

        actionSteps = [
          {
            stepNumber: 1,
            title: '受影響套件版本清查與隔離',
            detail: `確認專案中 ${cve.productName} 之部署範圍與漏洞影響層面。`,
          },
          {
            stepNumber: 2,
            title: '套用官方修補檔或升級版本',
            detail: `依官方資安通報將 ${cve.productName} 更新至免受 ${cve.id} 影響之安全版本。`,
          },
          {
            stepNumber: 3,
            title: '執行資安複測與防衛驗證',
            detail: '重新掃描該資產並檢查系統 Log 異常紀錄。',
          },
        ];

        mitigationPlan = `套用 ${cve.id} 官方安全修補檔，並於 WAF/網關層設定防禦規則。`;
        verificationMethod = '執行 SentinelCVE CVE 自動掃描複測與 Log 檢核。';
      }

      const newTicketPayload = {
        projectId: activeProjectDetail.id,
        projectCode: activeProjectDetail.code,
        projectName: activeProjectDetail.name,
        department: activeProjectDetail.department,
        title: assignCustomTitle,
        priority: assignPriority,
        status: 'OPEN',
        assigneeName: assigneeName || activeProjectDetail.ownerName,
        assigneeEmail: assigneeEmail,
        affectedProducts,
        cveCount,
        cveList,
        slaHours: assignSlaHours,
        executiveSummary,
        rootCauseAnalysis,
        actionSteps,
        mitigationPlan,
        verificationMethod,
      };

      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTicketPayload),
      });

      if (res.ok) {
        const createdTicket = await res.json();
        setTickets((prev) => [createdTicket, ...prev]);
        setAssignModalOpen(false);
        setSelectedTicket(createdTicket);
      } else {
        const err = await res.json();
        alert(`派發工單失敗: ${err.error || '未知錯誤'}`);
      }
    } catch (err) {
      console.error('Failed to assign ticket:', err);
      alert('派發工單時發生網路錯誤');
    } finally {
      setIsCreatingTicket(false);
    }
  };

  // Fetch Tickets on Load
  const fetchTickets = async () => {
    try {
      const res = await fetch('/api/tickets');
      if (res.ok) {
        const data = await res.json();
        setTickets(data);
      }
    } catch (err) {
      console.warn('Failed to fetch tickets:', err);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

  // Sync active project with最新 props
  useEffect(() => {
    if (activeProjectDetail) {
      const current = projects.find((p) => p.id === activeProjectDetail.id);
      if (current) {
        setActiveProjectDetail(current);
      }
    }
  }, [projects]);


  const handleUpdateTicketStatus = async (
    ticketId: string,
    newStatus: TicketStatus,
    extraFields?: Partial<Ticket>
  ) => {
    try {
      if (newStatus === 'RESOLVED' && !extraFields?.resolutionNote?.trim()) {
        const ticket = tickets.find((item) => item.id === ticketId) || selectedTicket;
        if (ticket) {
          setResolvingTicket(ticket);
          setResolutionNoteInput(ticket.resolutionNote || '');
        }
        return;
      }
      const targetTicket = tickets.find((t) => t.id === ticketId);
      const prevStatus = targetTicket ? targetTicket.status : 'OPEN';

      const updatePayload = {
        status: newStatus,
        ...extraFields,
      };

      const res = await fetch(`/api/tickets/${ticketId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatePayload),
      });

      if (res.ok) {
        const updated = await res.json();
        setTickets((prev) => prev.map((t) => (t.id === ticketId ? updated : t)));
        if (selectedTicket && selectedTicket.id === ticketId) {
          setSelectedTicket(updated);
        }
      } else {
        const error = await res.json().catch(() => ({}));
        alert(error.error || '工單更新失敗');
      }
    } catch (err) {
      console.error('Failed to update ticket status:', err);
    }
  };

  const submitResolveTicket = async () => {
    if (!resolvingTicket) return;
    if (!resolutionNoteInput.trim()) {
      alert('請填寫處理說明後再確認已解決。');
      return;
    }
    const ticket = resolvingTicket;
    await handleUpdateTicketStatus(ticket.id, 'RESOLVED', {
      resolutionNote: resolutionNoteInput.trim(),
      resolvedAt: new Date().toISOString(),
    });
    setResolvingTicket(null);
    setResolutionNoteInput('');
  };

  const handleSaveTicket = async () => {
    if (!editingTicket || !editingTicket.title.trim() || !editingTicket.assigneeName.trim()) {
      alert('工單標題與負責人為必填欄位。');
      return;
    }
    const res = await fetch(`/api/tickets/${editingTicket.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(editingTicket),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || '儲存工單失敗');
    setTickets((prev) => prev.map((ticket) => ticket.id === data.id ? data : ticket));
    if (selectedTicket?.id === data.id) setSelectedTicket(data);
    setEditingTicket(null);
  };

  const handleDeleteTicket = async (ticket: Ticket) => {
    if (!window.confirm(`確定刪除工單 ${ticket.ticketNo}？此操作無法復原。`)) return;
    const res = await fetch(`/api/tickets/${ticket.id}`, { method: 'DELETE' });
    if (!res.ok) return alert('刪除工單失敗');
    setTickets((prev) => prev.filter((item) => item.id !== ticket.id));
    if (selectedTicket?.id === ticket.id) setSelectedTicket(null);
  };

  const submitWaiveTicket = async () => {
    if (!waivingTicket) return;
    if (!waiveReasonInput.trim()) {
      alert('請填寫資安豁免申請原因！');
      return;
    }

    await handleUpdateTicketStatus(waivingTicket.id, 'WAIVED', {
      waiveReason: waiveReasonInput,
      waivedBy: waivedByInput || '資安長/預防應變小組',
      waivedAt: new Date().toISOString(),
    });

    setWaivingTicket(null);
    setWaiveReasonInput('');
    setWaivedByInput('');
  };

  const handleSendTicketEmail = async (ticketId: string, recipientEmail?: string) => {
    const res = await fetch(`/api/tickets/${ticketId}/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientEmail }),
    });
    if (!res.ok) {
      throw new Error('Failed to send email');
    }
  };

  // Modal & Edit Form States
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showEmailConfigModal, setShowEmailConfigModal] = useState(false);

  // Form State for Create/Edit Project
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formOwnerName, setFormOwnerName] = useState('');
  const [formOwnerEmail, setFormOwnerEmail] = useState('');
  const [formCustomerName, setFormCustomerName] = useState('');
  const [formContacts, setFormContacts] = useState<ProjectContact[]>([]);
  const [formSecondary, setFormSecondary] = useState('');
  const [formSelectedProducts, setFormSelectedProducts] = useState<string[]>([]);
  const [formNotifyEmail, setFormNotifyEmail] = useState(false);
  const [formCveNotifyEnabled, setFormCveNotifyEnabled] = useState(false);
  const [formNotifyMinCvss, setFormNotifyMinCvss] = useState(7.0);
  const [formNotifyCisaKevOnly, setFormNotifyCisaKevOnly] = useState(false);
  const [formNotifyFrequency, setFormNotifyFrequency] = useState<
    'REALTIME' | 'EVERY_15_MIN' | 'HOURLY' | 'DAILY' | 'WEEKLY'
  >('REALTIME');
  const [formTeamsWebhookUrl, setFormTeamsWebhookUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Product Binding Form State (For level 2 detail page)
  const [bindingModalOpen, setBindingModalOpen] = useState(false);
  const [bindProductId, setBindProductId] = useState('');
  const [bindTargetVersion, setBindTargetVersion] = useState('');
  const [bindEnvironment, setBindEnvironment] = useState<string>('');
  const [bindCustomNotes, setBindCustomNotes] = useState('');
  const [isEditingBinding, setIsEditingBinding] = useState(false);
  // Batch add matrix: one row per product, target version per deployment environment (blank = skip)
  type BindRow = { productId: string; notes: string; versions: Record<string, string> };
  const [bindRows, setBindRows] = useState<BindRow[]>([]);
  const [newProjectEnvName, setNewProjectEnvName] = useState('');

  // Email Config Form State
  const [smtpServer, setSmtpServer] = useState(emailConfig.smtpServer || '');
  const [smtpPort, setSmtpPort] = useState(emailConfig.smtpPort || 587);
  const [senderName, setSenderName] = useState(emailConfig.senderName || '');
  const [senderEmail, setSenderEmail] = useState(emailConfig.senderEmail || '');
  const [smtpUser, setSmtpUser] = useState(emailConfig.username || '');
  const [smtpPass, setSmtpPass] = useState(emailConfig.password || '');
  const [defaultRecipients, setDefaultRecipients] = useState(emailConfig.defaultRecipients?.join(', ') || '');
  const [isSavingEmailConfig, setIsSavingEmailConfig] = useState(false);

  // Test Dispatches
  const [testingProjectId, setTestingProjectId] = useState<string | null>(null);
  const [testingTeamsPrjId, setTestingTeamsPrjId] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<{
    success: boolean;
    recipient: string;
    message: string;
  } | null>(null);

  // Email Test State
  const [isTestingSmtp, setIsTestingSmtp] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<string | null>(null);

  // Filtered Departments
  const departments = Array.from(new Set(projects.map((p) => p.department || '未分類')));

  // Ensure the currently-set value (e.g. from a legacy project not yet in the maintained list)
  // still shows up as a selectable option so it isn't silently dropped when editing.
  const departmentOptions = Array.from(new Set([...orgDepartments, formDepartment].filter(Boolean)));
  const projectManagerOptions = Array.from(new Set([...orgProjectManagers, formOwnerName].filter(Boolean)));
  const environmentOptions = Array.from(
    new Set([...(activeProjectDetail?.deploymentEnvironments || []), bindEnvironment].filter(Boolean))
  );

  // Filtered Projects
  const filteredProjects = projects.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.ownerName.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesDept = selectedDept === 'ALL' || p.department === selectedDept;
    return matchesSearch && matchesDept;
  });

  const sortValue = (p: Project, key: string): string | number => {
    switch (key) {
      case 'code': return p.code.toLowerCase();
      case 'name': return p.name.toLowerCase();
      case 'dept': return (p.department || '').toLowerCase();
      case 'owner': return (p.ownerName || '').toLowerCase();
      case 'cust': return (p.customerName || '').toLowerCase();
      case 'n': return (p.productBindings || []).length;
      case 'date': return p.createdAt || '';
      default: return '';
    }
  };
  const sortedProjects = prjSort
    ? [...filteredProjects].sort((a, b) => {
        const va = sortValue(a, prjSort.key);
        const vb = sortValue(b, prjSort.key);
        const c = va < vb ? -1 : va > vb ? 1 : 0;
        return prjSort.dir === 'asc' ? c : -c;
      })
    : filteredProjects;
  const totalPages = Math.max(1, Math.ceil(sortedProjects.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedProjects = sortedProjects.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const toggleSort = (key: string) =>
    setPrjSort((s) => (s && s.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }));

  const openCreateModal = () => {
    setEditingProject(null);
    setFormCode('');
    setFormName('');
    setFormDescription('');
    setFormDepartment('');
    setFormOwnerName('');
    setFormOwnerEmail('');
    setFormSecondary('');
    setFormCustomerName('');
    setFormContacts([]);
    setFormSelectedProducts([]);
    setFormNotifyEmail(false);
    setFormCveNotifyEnabled(false);
    setFormNotifyMinCvss(7.0);
    setFormNotifyCisaKevOnly(false);
    setFormNotifyFrequency('REALTIME');
    setFormTeamsWebhookUrl('');
    setIsCreating(true);
  };

  const openEditModal = (prj: Project) => {
    setEditingProject(prj);
    setFormCode(prj.code);
    setFormName(prj.name);
    setFormDescription(prj.description || '');
    setFormDepartment(prj.department || '內部事業群');
    setFormOwnerName(prj.ownerName);
    setFormOwnerEmail('');
    setFormSecondary('');
    setFormCustomerName(prj.customerName || '');
    setFormContacts(contactsOf(prj).map((ct) => ({ ...ct })));
    setFormSelectedProducts(prj.productIds || []);
    setFormNotifyEmail(prj.notifyEmail);
    setFormCveNotifyEnabled(prj.cveNotifyEnabled !== false);
    setFormNotifyMinCvss(prj.notifyMinCvss || 7.0);
    setFormNotifyCisaKevOnly(prj.notifyCisaKevOnly || false);
    setFormNotifyFrequency(prj.notifyFrequency || 'REALTIME');
    setFormTeamsWebhookUrl(prj.teamsWebhookUrl || '');
    setIsCreating(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      alert('請填寫專案名稱！');
      return;
    }

    setIsSubmitting(true);
    const cleanContacts = formContacts
      .map((ct) => ({ name: ct.name.trim(), email: ct.email.trim(), note: (ct.note || '').trim() }))
      .filter((ct) => ct.name || ct.email || ct.note);
    const payload = {
      code: formCode,
      name: formName,
      description: formDescription,
      department: formDepartment,
      ownerName: formOwnerName || '未指定負責人',
      ownerEmail: '',
      customerName: formCustomerName.trim(),
      contacts: cleanContacts,
      contactName: cleanContacts[0]?.name || '',
      contactEmail: cleanContacts[0]?.email || '',
      secondaryContacts: [],
      productIds: formSelectedProducts,
      notifyEmail: formNotifyEmail,
      cveNotifyEnabled: formCveNotifyEnabled,
      notifyMinCvss: formNotifyMinCvss,
      notifyCisaKevOnly: formNotifyCisaKevOnly,
      notifyFrequency: formNotifyFrequency,
      teamsWebhookUrl: formTeamsWebhookUrl,
    };

    try {
      if (editingProject) {
        const res = await fetch(`/api/projects/${editingProject.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const updated = await res.json();
          if (activeProjectDetail?.id === updated.id) {
            setActiveProjectDetail(updated);
          }
        }
      } else {
        await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }
      setIsCreating(false);
      setEditingProject(null);
      onRefreshData();
    } catch (err) {
      console.error('Failed to save project:', err);
      alert('儲存專案資訊時發生錯誤。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteProject = async (id: string, name: string) => {
    if (!confirm(`確定要刪除專案【${name}】嗎？此操作無法復原。`)) return;
    try {
      const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
      if (res.ok) {
        if (activeProjectDetail?.id === id) {
          setActiveProjectDetail(null);
        }
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to delete project:', err);
    }
  };

  // Add rows to the batch matrix, prefilled with the project's existing bindings for that product.
  const addBindRow = (productId: string) => {
    if (!productId || bindRows.some((r) => r.productId === productId)) return;
    const existing = (activeProjectDetail?.productBindings || []).filter((b) => b.productId === productId);
    const versions: Record<string, string> = {};
    existing.forEach((b) => {
      if (b.environment) versions[b.environment] = b.targetVersion || '';
    });
    setBindRows([...bindRows, { productId, notes: existing[0]?.customNotes || '', versions }]);
  };

  // Add / Update Product Version Bindings in Level 2 Detail Page (batch matrix when adding, single when editing)
  const handleAddProductBinding = async () => {
    if (!activeProjectDetail) return;

    type Entry = { productId: string; environment: string; version: string; notes: string };
    let entries: Entry[];
    if (isEditingBinding) {
      if (!bindProductId) {
        alert('請選擇要套用的產品！');
        return;
      }
      if (!bindTargetVersion.trim()) {
        alert('請輸入此專案特定套用版本號！');
        return;
      }
      if (!bindEnvironment) {
        alert('請選擇部署環境！');
        return;
      }
      entries = [{ productId: bindProductId, environment: bindEnvironment, version: bindTargetVersion.trim(), notes: bindCustomNotes }];
    } else {
      entries = bindRows.flatMap((row) =>
        Object.entries(row.versions)
          .map(([environment, version]) => ({ productId: row.productId, environment, version: version.trim(), notes: row.notes }))
          .filter((e) => e.version)
      );
      if (entries.length === 0) {
        alert('請至少在一個格子填入版本號！');
        return;
      }
    }

    const existingBindings = activeProjectDetail.productBindings || [];
    const newBindings: ProjectProductBinding[] = [];
    for (const entry of entries) {
      const prodObj = products.find((p) => p.id === entry.productId);
      if (!prodObj) continue;
      const existingBinding = existingBindings.find(
        (b) => b.productId === entry.productId && (b.environment || '') === entry.environment
      );
      newBindings.push({
        productId: prodObj.id,
        productName: prodObj.name,
        vendor: prodObj.vendor,
        cpeKeyword: prodObj.cpeKeyword,
        targetVersion: entry.version,
        environment: entry.environment,
        customNotes: entry.notes,
        boundAt: existingBinding?.boundAt || new Date().toISOString(),
        productCpe: prodObj.cpe,
        autoScanEnabled: existingBinding?.autoScanEnabled ?? true,
        scanIntervalMinutes: existingBinding?.scanIntervalMinutes ?? 1440,
        lastScannedAt: existingBinding?.lastScannedAt,
        detectedCveCount: existingBinding?.detectedCveCount ?? 0,
        activeAlertCount: existingBinding?.activeAlertCount ?? 0,
      });
    }
    if (newBindings.length === 0) return;

    const updatedProductIds = Array.from(
      new Set([...activeProjectDetail.productIds, ...newBindings.map((b) => b.productId)])
    );
    const updatedBindings = [
      ...existingBindings.filter(
        (b) => !newBindings.some((n) => n.productId === b.productId && (n.environment || '') === (b.environment || ''))
      ),
      ...newBindings,
    ];

    try {
      const res = await fetch(`/api/projects/${activeProjectDetail.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: updatedProductIds,
          productBindings: updatedBindings,
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        setActiveProjectDetail(updated);
        setBindingModalOpen(false);
        setBindProductId('');
        setBindTargetVersion('');
        setBindRows([]);
        setBindCustomNotes('');
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to add product binding:', err);
      alert('新增套用產品失敗');
    }
  };
  const handleRemoveProductBinding = async (productId: string, environment: string) => {
    if (!activeProjectDetail) return;
    if (!confirm('確定要自此專案解除該產品及版本的套用設定嗎？')) return;

    const updatedBindings = (activeProjectDetail.productBindings || []).filter(
      (b) => !(b.productId === productId && (b.environment || '') === environment)
    );
    const updatedProductIds = activeProjectDetail.productIds.filter(
      (id) => id !== productId || updatedBindings.some((b) => b.productId === id)
    );

    try {
      const res = await fetch(`/api/projects/${activeProjectDetail.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: updatedProductIds,
          productBindings: updatedBindings,
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        setActiveProjectDetail(updated);
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to remove product binding:', err);
    }
  };

  // Scans a single project's product binding (its specific target version) for CVEs via the
  // per-binding NVD CPE match endpoint, rather than a global per-MonitoredProduct scan.
  const [scanningBindingId, setScanningBindingId] = useState<string | null>(null);
  const handleScanBinding = async (productId: string, environment: string) => {
    if (!activeProjectDetail) return;
    setScanningBindingId(`${productId}::${environment}`);
    try {
      const res = await fetch(`/api/projects/${activeProjectDetail.id}/bindings/${encodeURIComponent(productId)}/scan?environment=${encodeURIComponent(environment)}`, {
        method: 'POST',
      });
      const result = await res.json();
      if (res.ok) {
        onRefreshData();
        const refreshed = await fetch(`/api/projects`).then((r) => r.json());
        const match = Array.isArray(refreshed) ? refreshed.find((p: Project) => p.id === activeProjectDetail.id) : null;
        if (match) setActiveProjectDetail(match);
        alert(`掃描完成：發現 ${result.detectedCveCount} 項 CVE，新增 ${result.alertsTriggered} 則警報。`);
      } else {
        alert(`掃描失敗：${result.error || '未知錯誤'}`);
      }
    } catch (err) {
      console.error('Failed to scan project binding:', err);
      alert('掃描失敗');
    } finally {
      setScanningBindingId(null);
    }
  };

  // Per-project deployment environments (each customer/project may use a different set,
  // e.g. DEV/SIT/UAT/PRD by default, so this is maintained on the Project itself rather
  // than as a global system-wide setting).
  const handleAddProjectEnvironment = async (name: string) => {
    if (!activeProjectDetail || !name.trim()) return;
    const trimmed = name.trim();
    const existing = activeProjectDetail.deploymentEnvironments || [];
    if (existing.includes(trimmed)) return;
    const updatedEnvironments = [...existing, trimmed];

    try {
      const res = await fetch(`/api/projects/${activeProjectDetail.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deploymentEnvironments: updatedEnvironments }),
      });
      if (res.ok) {
        const updated = await res.json();
        setActiveProjectDetail(updated);
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to add project deployment environment:', err);
    }
  };

  const handleRemoveProjectEnvironment = async (name: string) => {
    if (!activeProjectDetail) return;
    if (!confirm(`確定要移除此專案的部署環境「${name}」嗎？`)) return;
    const updatedEnvironments = (activeProjectDetail.deploymentEnvironments || []).filter((e) => e !== name);

    try {
      const res = await fetch(`/api/projects/${activeProjectDetail.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deploymentEnvironments: updatedEnvironments }),
      });
      if (res.ok) {
        const updated = await res.json();
        setActiveProjectDetail(updated);
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to remove project deployment environment:', err);
    }
  };

  const handleTestEmailDispatch = async (prj: Project) => {
    setTestingProjectId(prj.id);
    setDispatchResult(null);
    try {
      const res = await fetch(`/api/projects/${prj.id}/notify-test`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setDispatchResult({
          success: true,
          recipient: `${prj.ownerName} <${prj.ownerEmail}>`,
          message: data.message || `測試 Email 已派送給 ${prj.ownerName}`,
        });
      } else {
        setDispatchResult({
          success: false,
          recipient: prj.ownerEmail,
          message: data.error || '測試郵件派送失敗，請檢查 Email 設定。',
        });
      }
    } catch (err: any) {
      setDispatchResult({
        success: false,
        recipient: prj.ownerEmail,
        message: err?.message || '無法連線至郵件派送伺服器',
      });
    } finally {
      setTestingProjectId(null);
    }
  };

  const handleTestTeamsDispatch = async (prj: Project) => {
    const webhookUrl = prj.teamsWebhookUrl || formTeamsWebhookUrl;
    if (!webhookUrl) {
      alert('請先填寫專案的 Teams Webhook URL');
      return;
    }
    setTestingTeamsPrjId(prj.id);
    setDispatchResult(null);
    try {
      const res = await fetch(`/api/projects/${prj.id}/notify-teams-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setDispatchResult({
          success: true,
          recipient: 'Teams Webhook 頻道',
          message: data.message || `測試通報已成功推送至【${prj.name}】Teams 頻道`,
        });
      } else {
        setDispatchResult({
          success: false,
          recipient: 'Teams Webhook 頻道',
          message: data.error || 'Teams 測試推送失敗，請檢查 Webhook URL 是否正確',
        });
      }
    } catch (err: any) {
      setDispatchResult({
        success: false,
        recipient: 'Teams Webhook 頻道',
        message: err?.message || '無法連線至 Teams Webhook 伺服器',
      });
    } finally {
      setTestingTeamsPrjId(null);
    }
  };

  const handleManualProjectNotify = async (prj: Project, kind: 'CVE') => {
    setManualNotifyKind(kind);
    try {
      const res = await fetch(`/api/projects/${prj.id}/notify-cve-now`, { method: 'POST' });
      const data = await res.json();
      alert(data.message || data.error || (res.ok ? 'Teams 通知已送出。' : 'Teams 通知發送失敗。'));
    } catch (err: any) { alert(err?.message || '無法連線至通知服務。'); }
    finally { setManualNotifyKind(null); }
  };

  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingEmailConfig(true);
    const recipientsArray = defaultRecipients
      .split(',')
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    const payload: Partial<EmailNotificationConfig> = {
      smtpServer,
      smtpPort: Number(smtpPort),
      senderName,
      senderEmail,
      username: smtpUser,
      password: smtpPass,
      defaultRecipients: recipientsArray,
    };

    try {
      const res = await fetch('/api/email/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setShowEmailConfigModal(false);
        onRefreshData();
      }
    } catch (err) {
      console.error('Failed to save email config:', err);
    } finally {
      setIsSavingEmailConfig(false);
    }
  };

  const handleTestSmtpConnection = async () => {
    setIsTestingSmtp(true);
    setSmtpTestResult(null);
    try {
      const res = await fetch('/api/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testEmail: senderEmail || 'security-lead@company.com',
          recipientName: senderName || '資安長',
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSmtpTestResult(`✅ SMTP 測試成功！通報訊息已派送至 ${data.sentTo}`);
      } else {
        setSmtpTestResult(`❌ 測試失敗: ${data.error || '伺服器拒絕連線'}`);
      }
    } catch (err: any) {
      setSmtpTestResult(`❌ 連線錯誤: ${err?.message || '網路異常'}`);
    } finally {
      setIsTestingSmtp(false);
    }
  };

  // Helper for status badge
  const getFrequencyLabel = (freq?: string) => {
    switch (freq) {
      case 'EVERY_15_MIN':
        return { label: '⏱️ 每 15 分鐘彙整', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
      case 'HOURLY':
        return { label: '🕐 每小時摘要', bg: 'bg-blue-50 text-blue-700 border-blue-200' };
      case 'DAILY':
        return { label: '📅 每日總結日報', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
      case 'WEEKLY':
        return { label: '📆 每週安全週報', bg: 'bg-purple-50 text-purple-700 border-purple-200' };
      case 'REALTIME':
      default:
        return { label: '⚡ 即時觸發 (當下發送)', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    }
  };

  const getTicketStatusMeta = (status: TicketStatus) => ({
    OPEN: { label: '已派單／待處理', className: 'bg-amber-50 text-amber-800 border-amber-300' },
    IN_PROGRESS: { label: '處理中', className: 'bg-blue-50 text-blue-800 border-blue-300' },
    RESOLVED: { label: '已解決', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
    CLOSED: { label: '已結案', className: 'bg-slate-100 text-slate-700 border-slate-300' },
    WAIVED: { label: '已豁免', className: 'bg-purple-50 text-purple-800 border-purple-300' },
  }[status]);

  // =========================================================================
  // RENDER LEVEL 2: PROJECT DETAIL & SETTINGS PAGE
  // =========================================================================
  if (activeProjectDetail) {
    const prj = activeProjectDetail;
    // One row per binding (product + environment), so the same product can be applied to several environments.
    const prjRows = (prj.productBindings || []).map((binding) => ({
      binding,
      p: products.find((x) => x.id === binding.productId) ||
        ({ id: binding.productId, name: binding.productName, vendor: binding.vendor } as MonitoredProduct),
    }));
    const prjTickets = tickets.filter((t) => t.projectId === prj.id);
    const resolvedTicketsCount = prjTickets.filter((t) => t.status === 'RESOLVED').length;
    const closedTicketsCount = prjTickets.filter((t) => t.status === 'CLOSED').length;

    // CVE candidates are aggregated from each product binding's own latest-scan snapshot
    // (binding.cves), not from a global fuzzy name/vendor match — this correctly isolates
    // each project to only the CVEs its own bound product+version actually produced, so a
    // patched/upgraded binding's resolved CVEs disappear while other projects/bindings still
    // using a vulnerable version continue to see them.
    const prjCves = (() => {
      const merged = new Map<string, CVEItem>();
      (prj.productBindings || []).forEach((binding) => {
        (binding.cves || []).forEach((cve) => {
          if (!merged.has(cve.id)) merged.set(cve.id, cve);
        });
      });
      return Array.from(merged.values());
    })();
    const maxProjectCvss = prjCves.reduce((max, cve) => Math.max(max, Number(cve.cvss?.baseScore) || 0), 0);
    const prjKevCount = prjCves.filter((cve) => cve.cisaKev).length;

    const savedNotify: NotifyDraft = {
      cveNotifyEnabled: prj.cveNotifyEnabled !== false,
      cveNotifyFrequency: prj.cveNotifyFrequency || prj.notifyFrequency || 'REALTIME',
      teamsNotifyEnabled: prj.teamsNotifyEnabled !== false,
      teamsWebhookUrl: prj.teamsWebhookUrl || '',
      notifyEmail: !!prj.notifyEmail,
      notifyEmailRecipientIds: prj.notifyEmailRecipientIds || [],
      notifyMinCvss: prj.notifyMinCvss ?? 7.0,
      notifyCisaKevOnly: !!prj.notifyCisaKevOnly,
    };
    const draft: NotifyDraft = notifyDraft ?? savedNotify;
    const notifyDirty = notifyDraft !== null && JSON.stringify(notifyDraft) !== JSON.stringify(savedNotify);
    const patchDraft = (patch: Partial<NotifyDraft>) => {
      setNotifySaveNotice(null);
      setNotifyDraft({ ...draft, ...patch });
    };
    const confirmDiscardNotify = () =>
      !(activeDetailSubTab === 'notifications' && notifyDirty) ||
      window.confirm('通知管道與頻率設定有尚未儲存的變更，確定要離開並捨棄嗎？');
    const switchDetailTab = (tab: typeof activeDetailSubTab) => {
      if (tab === activeDetailSubTab) return;
      if (!confirmDiscardNotify()) return;
      setNotifyDraft(null);
      setActiveDetailSubTab(tab);
    };
    const handleSaveNotify = async () => {
      setIsSavingNotify(true);
      setNotifySaveNotice(null);
      try {
        const body: Record<string, unknown> = { ...draft };
        if (draft.cveNotifyFrequency !== savedNotify.cveNotifyFrequency) {
          body.cveNotifyNextRunAt = new Date().toISOString();
        }
        const res = await fetch(`/api/projects/${prj.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const updated = await res.json();
        setActiveProjectDetail(updated);
        setNotifyDraft(null);
        setNotifySaveNotice('已儲存通知設定');
        onRefreshData();
      } catch (error: any) {
        setNotifySaveNotice(`儲存失敗：${error?.message || '未知錯誤'}`);
      } finally {
        setIsSavingNotify(false);
      }
    };
    const frequencyOptionLabel: Record<string, string> = {
      REALTIME: '⚡ 即時',
      EVERY_15_MIN: '⏱️ 每 15 分鐘',
      HOURLY: '🕐 每小時',
      DAILY: '📅 每日',
      WEEKLY: '📆 每週',
    };

    const filteredPrjCves = prjCves.filter((cve) => {
      const q = vulnSearchTerm.toLowerCase();
      const matchesSearch =
        !q ||
        cve.id.toLowerCase().includes(q) ||
        (cve.title && cve.title.toLowerCase().includes(q)) ||
        (cve.description && cve.description.toLowerCase().includes(q)) ||
        (cve.productName && cve.productName.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      if (vulnSeverityFilter === 'ALL') return true;
      if (vulnSeverityFilter === 'CISA_KEV') return cve.cisaKev;
      return cve.cvss?.severity === vulnSeverityFilter;
    });

    return (
      <div className="space-y-6 animate-fade-in">
        {/* Level 2 Breadcrumb & Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="space-y-1">
            <div className="flex items-center space-x-2 text-xs text-slate-500">
              <button
                onClick={() => { if (confirmDiscardNotify()) { setNotifyDraft(null); setActiveProjectDetail(null); } }}
                className="hover:text-blue-600 font-bold flex items-center space-x-1 text-slate-600 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>返回專案清單</span>
              </button>
              <span>/</span>
              <span className="font-mono text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-bold border border-blue-200">
                {prj.code}
              </span>
              <span>/</span>
              <span className="font-semibold text-slate-900">{prj.name}</span>
            </div>

            <div className="flex items-center space-x-2 pt-1">
              <span className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
                <FolderKanban className="w-5 h-5" />
              </span>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                {prj.name} (專案詳細資訊與個別設定)
              </h1>
            </div>
          </div>

        {/* Level 2 Sub-Tabs Navigation */}
        <div className="flex items-center space-x-1 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80 overflow-x-auto no-scrollbar">
          <button
            onClick={() => switchDetailTab('general')}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeDetailSubTab === 'general'
                ? 'bg-white text-blue-700 shadow-2xs border border-blue-200 font-extrabold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <UserCheck className="w-4 h-4 text-blue-600" />
            <span>1. 專案基本資訊</span>
          </button>
          <button
            onClick={() => switchDetailTab('environments')}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeDetailSubTab === 'environments'
                ? 'bg-white text-emerald-700 shadow-2xs border border-emerald-200 font-extrabold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <Server className="w-4 h-4 text-emerald-600" />
            <span>2. 部署環境設定 ({(prj.deploymentEnvironments || []).length})</span>
          </button>
          <button
            onClick={() => switchDetailTab('products')}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeDetailSubTab === 'products'
                ? 'bg-white text-indigo-700 shadow-2xs border border-indigo-200 font-extrabold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <Layers className="w-4 h-4 text-indigo-600" />
            <span>3. 使用產品清單 ({prjRows.length})</span>
          </button>
          <button
            onClick={() => switchDetailTab('notifications')}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeDetailSubTab === 'notifications'
                ? 'bg-white text-amber-700 shadow-2xs border border-amber-200 font-extrabold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <Bell className="w-4 h-4 text-amber-600" />
            <span>4. 通知管道與頻率設定</span>
          </button>
          <button
            onClick={() => switchDetailTab('vulnerabilities')}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeDetailSubTab === 'vulnerabilities'
                ? 'bg-white text-rose-700 shadow-2xs border border-rose-200 font-extrabold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            <span>5. 專案產品弱點列表 ({prjCves.length})</span>
          </button>
        </div>
        </div>

        {/* Dispatch Result Toast */}
        {dispatchResult && (
          <div
            className={`p-4 rounded-xl text-xs font-semibold flex items-center justify-between border ${
              dispatchResult.success
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center space-x-2">
              <Bell className="w-4 h-4 shrink-0" />
              <span>
                【{dispatchResult.recipient}】: {dispatchResult.message}
              </span>
            </div>
            <button onClick={() => setDispatchResult(null)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Project KPI & Status Grid (shown only in basic info) */}
        {activeDetailSubTab === 'general' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>綁定監控產品</span>
                <Layers className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900">{prjRows.length} 項產品</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>CVE 分析數</span>
                <ShieldAlert className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-xl font-extrabold text-amber-600">{prjCves.length} 條 CVE</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>CISA KEV 在野攻擊</span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div className={`text-xl font-extrabold ${prjKevCount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>{prjKevCount} 項</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>CVE 通知門檻</span>
                <Bell className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-xl font-extrabold text-amber-700">CVSS ≥ {prj.notifyMinCvss ?? 7}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>最高已知分數</span>
                <ShieldAlert className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-xl font-extrabold text-rose-700">{maxProjectCvss > 0 ? maxProjectCvss.toFixed(1) : '無資料'}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>通知管道與頻率</span>
                <Clock className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-extrabold text-emerald-700 truncate">
                {savedNotify.cveNotifyEnabled ? (frequencyOptionLabel[savedNotify.cveNotifyFrequency] || savedNotify.cveNotifyFrequency) : '已停用'}
              </div>
            </div>
          </div>
        )}

        {/* SUB TAB 1: General Info */}
        {activeDetailSubTab === 'general' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center space-x-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                <span>專案基本資訊</span>
              </h3>
              <button
                onClick={() => openEditModal(prj)}
                className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs flex items-center space-x-1 transition-colors border border-blue-200"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>編輯基本資訊</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
                <span className="text-xs font-bold text-slate-500">專案Code與名稱</span>
                <div className="flex items-center space-x-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded border border-blue-200">
                    {prj.code}
                  </span>
                  <span className="text-base font-extrabold text-slate-900">{prj.name}</span>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
                <span className="text-xs font-bold text-slate-500">隸屬部門與事業群</span>
                <div className="text-sm font-bold text-slate-800 flex items-center space-x-2">
                  <Building2 className="w-4 h-4 text-slate-500" />
                  <span>{prj.department || '未定義部門'}</span>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
                <span className="text-xs font-bold text-slate-500 flex items-center space-x-1">
                  <UserCheck className="w-4 h-4 text-blue-600" />
                  <span>專案經理</span>
                </span>
                <div className="text-sm font-extrabold text-slate-900">{prj.ownerName || '未指定負責人'}</div>
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 md:col-span-3">
                <span className="text-xs font-bold text-slate-500">客戶與窗口資訊</span>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-slate-800">
                  <div><span className="text-xs text-slate-500 block">客戶名稱</span><span className="font-bold">{prj.customerName || '—'}</span></div>
                  <div className="md:col-span-2">
                    <span className="text-xs text-slate-500 block">窗口</span>
                    {contactsOf(prj).length === 0 ? (
                      <span className="font-bold">—</span>
                    ) : (
                      <ul className="space-y-0.5">
                        {contactsOf(prj).map((ct, i) => (
                          <li key={i} className="font-bold break-all">
                            {ct.name || '（未填姓名）'}
                            {ct.email && <span className="font-normal text-slate-600"> · {ct.email}</span>}
                            {ct.note && <span className="block font-normal text-xs text-slate-500 whitespace-pre-wrap">備註：{ct.note}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

              </div>
            </div>
          </div>
        )}

        {/* SUB TAB 2: Products & Target Version Bindings (使用產品清單) */}
        {/* SUB TAB 2: Deployment Environments */}
        {activeDetailSubTab === 'environments' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center space-x-2">
                <Server className="w-4 h-4 text-blue-600" />
                <span>部署環境設定</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                各客戶/專案所使用的環境不盡相同，請於此自行維護（預設 DEV / SIT / UAT / PRD），供「使用產品清單」頁籤中的「部署環境」選單使用。
              </p>
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <div className="bg-slate-50 border-b border-slate-200 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-700 uppercase flex items-center space-x-1.5">
                  <Server className="w-3.5 h-3.5 text-blue-600" />
                  <span>部署環境清單</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newProjectEnvName}
                    onChange={(e) => setNewProjectEnvName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleAddProjectEnvironment(newProjectEnvName);
                        setNewProjectEnvName('');
                      }
                    }}
                    placeholder="輸入新的部署環境名稱"
                    className="flex-1 bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500 shadow-2xs"
                  />
                  <button
                    type="button"
                    disabled={!newProjectEnvName.trim()}
                    onClick={() => {
                      handleAddProjectEnvironment(newProjectEnvName);
                      setNewProjectEnvName('');
                    }}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-sm transition-all disabled:opacity-50 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新增</span>
                  </button>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {(prj.deploymentEnvironments || []).length === 0 && (
                  <div className="px-4 py-6 text-center text-slate-400 text-xs">尚無部署環境資料，請於上方新增。</div>
                )}
                {(prj.deploymentEnvironments || []).map((env) => (
                  <div key={env} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50/60">
                    <span className="text-xs font-bold text-slate-900">{env}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveProjectEnvironment(env)}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                      title={`移除 ${env}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeDetailSubTab === 'products' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center space-x-2">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <span>使用產品清單</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  可為不同專案個別指定產品的「目標套用版本號」、「部署環境」與「自訂備註」
                </p>
              </div>

              <button
                onClick={() => {
                  onRefreshData();
                  setBindProductId('');
                  setBindTargetVersion('');
                  setBindEnvironment('');
                  setBindRows([]);
                  setIsEditingBinding(false);
                  setBindingModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 transition-colors shadow-2xs"
              >
                <Plus className="w-4 h-4" />
                <span>新增產品</span>
              </button>
            </div>

            {/* Environment filter tabs: 全部 + one tab per project deployment environment */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                onClick={() => setProductsEnvFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors border ${
                  productsEnvFilter === 'ALL'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                全部 ({prjRows.length})
              </button>
              {(prj.deploymentEnvironments || []).map((env) => {
                const envCount = prjRows.filter((r) => r.binding.environment === env).length;
                return (
                  <button
                    key={env}
                    onClick={() => setProductsEnvFilter(env)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors border ${
                      productsEnvFilter === env
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {env} ({envCount})
                  </button>
                );
              })}
            </div>

            {(() => {
              const envFilteredProducts = prjRows.filter((r) =>
                productsEnvFilter === 'ALL' ? true : r.binding.environment === productsEnvFilter
              );

              const sortedProducts = [...envFilteredProducts].sort((a, b) => {
                if (!productsSortKey) return 0;
                const bindingA = a.binding;
                const bindingB = b.binding;
                let valA: string | number = '';
                let valB: string | number = '';
                switch (productsSortKey) {
                  case 'name':
                    valA = a.p.name.toLowerCase();
                    valB = b.p.name.toLowerCase();
                    break;
                  case 'version':
                    valA = (bindingA?.targetVersion || a.p.currentVersion || '').toLowerCase();
                    valB = (bindingB?.targetVersion || b.p.currentVersion || '').toLowerCase();
                    break;
                  case 'latestVersion':
                    valA = versionEvents.filter((ev) => ev.productId === a.p.id && ev.affectedProjects.some((x) => x.projectId === prj.id && (x.environment || '') === (bindingA?.environment || ''))).length;
                    valB = versionEvents.filter((ev) => ev.productId === b.p.id && ev.affectedProjects.some((x) => x.projectId === prj.id && (x.environment || '') === (bindingB?.environment || ''))).length;
                    break;
                  case 'environment':
                    valA = (bindingA?.environment || '').toLowerCase();
                    valB = (bindingB?.environment || '').toLowerCase();
                    break;
                  case 'cveCount':
                    valA = bindingA?.detectedCveCount ?? 0;
                    valB = bindingB?.detectedCveCount ?? 0;
                    break;
                  case 'lastScanned':
                    valA = bindingA?.lastScannedAt ? new Date(bindingA.lastScannedAt).getTime() : 0;
                    valB = bindingB?.lastScannedAt ? new Date(bindingB.lastScannedAt).getTime() : 0;
                    break;
                }
                if (valA < valB) return productsSortDir === 'asc' ? -1 : 1;
                if (valA > valB) return productsSortDir === 'asc' ? 1 : -1;
                return 0;
              });

              if (prjRows.length === 0) {
                return (
                  <div className="p-8 text-center text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                    <Boxes className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-700">該專案尚未綁定任何監控產品</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      點擊上方【新增產品】選取產品與指定版號
                    </p>
                  </div>
                );
              }

              if (sortedProducts.length === 0) {
                return (
                  <div className="p-8 text-center text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                    <Boxes className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-700">此部署環境尚無套用產品</p>
                  </div>
                );
              }

              return (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl shadow-2xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-extrabold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('name')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>產品名稱</span>
                          {renderProductsSortIcon('name')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('version')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>套用版本</span>
                          {renderProductsSortIcon('version')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('latestVersion')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>新版本提示</span>
                          {renderProductsSortIcon('latestVersion')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('environment')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>部署環境</span>
                          {renderProductsSortIcon('environment')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('cveCount')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>偵測漏洞</span>
                          {renderProductsSortIcon('cveCount')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button onClick={() => toggleProductsSort('lastScanned')} className="flex items-center gap-1 hover:text-blue-700">
                          <span>上次掃描</span>
                          {renderProductsSortIcon('lastScanned')}
                        </button>
                      </th>
                      <th className="px-4 py-3">備註</th>
                      <th className="px-4 py-3 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {sortedProducts.map(({ p, binding }) => {
                      const scanKey = `${binding.productId}::${binding.environment || ''}`;
                      const effectiveVersion = binding?.targetVersion || p.currentVersion || '未指定版本';

                      return (
                        <tr key={scanKey} className="hover:bg-slate-50/80 transition-colors align-top">
                          <td className="px-4 py-3.5">
                            <div className="font-extrabold text-slate-900 text-sm">{p.name}</div>
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="font-mono font-bold text-blue-700 text-xs">{effectiveVersion}</span>
                          </td>

                          <td className="px-4 py-3.5">
                            {(() => {
                              const same = versionEvents
                                .filter((ev) => ev.productId === binding.productId && ev.affectedProjects.some((a) => a.projectId === prj.id && (a.environment || '') === (binding.environment || '')))
                                .sort((x, y) => (x.detectedAt < y.detectedAt ? 1 : -1));
                              const sameIds = new Set(same.map((s) => s.id));
                              const inOwnLine = (ev: ProductVersionEvent) => {
                                const tv = (binding.targetVersion || '').replace(/^v/i, '');
                                const ln = ev.versionLine;
                                return !!tv && !!ln && (tv === ln || tv.startsWith(ln + '.'));
                              };
                              const otherLines = new Map<string, ProductVersionEvent>();
                              versionEvents
                                .filter((ev) => ev.productId === binding.productId && !sameIds.has(ev.id) && !inOwnLine(ev))
                                .forEach((ev) => {
                                  const key = ev.versionLine || ev.version;
                                  const cur = otherLines.get(key);
                                  if (!cur || ev.detectedAt > cur.detectedAt) otherLines.set(key, ev);
                                });
                              const key = scanKey;
                              const expanded = !!expandedHints[key];
                              if (same.length === 0) {
                                return (
                                  <div className="space-y-1">
                                    <span className="text-[11px] font-bold text-emerald-600">✓ 已是同版本線最新</span>
                                    {otherLines.size > 0 && (
                                      <div className="text-[10px] text-slate-400">
                                        其他版本線：{[...otherLines.values()].slice(0, 3).map((o) => `${o.version}${o.channel === 'LTS' ? ' (LTS)' : ''}`).join('、')}
                                      </div>
                                    )}
                                  </div>
                                );
                              }
                              const shown = expanded ? same : same.slice(0, 1);
                              return (
                                <div className="space-y-1">
                                  {shown.map((ev) => (
                                    <div key={ev.id} className="text-[11px]">
                                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-bold">有新版本</span>{' '}
                                      <span className="font-mono font-bold text-blue-700">{ev.version}</span>
                                    </div>
                                  ))}
                                  {same.length > 1 && (
                                    <button
                                      onClick={() => setExpandedHints((prev) => ({ ...prev, [key]: !expanded }))}
                                      className="text-[10px] text-blue-600 font-bold hover:underline"
                                    >
                                      {expanded ? '收合' : `另有 ${same.length - 1} 個較新版本`}
                                    </button>
                                  )}
                                  {otherLines.size > 0 && (
                                    <div className="text-[10px] text-slate-400">
                                      其他版本線：{[...otherLines.values()].slice(0, 3).map((o) => `${o.version}${o.channel === 'LTS' ? ' (LTS)' : ''}`).join('、')}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="font-bold text-slate-800 text-xs">
                              {binding?.environment || '未指定環境'}
                            </span>
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="font-bold text-slate-700 text-[11px]">{binding?.detectedCveCount ?? 0} 個</span>
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="text-[11px] text-slate-500">
                              {binding?.lastScannedAt ? new Date(binding.lastScannedAt).toLocaleString('zh-TW') : '尚未掃描'}
                            </span>
                          </td>

                          <td className="px-4 py-3.5">
                            {binding?.customNotes ? (
                              <span className="text-[11px] text-slate-600">{binding.customNotes}</span>
                            ) : (
                              <span className="text-[11px] text-slate-300">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="flex items-center justify-end space-x-1.5">
                              <button
                                onClick={() => handleScanBinding(binding.productId, binding.environment || '')}
                                disabled={scanningBindingId === scanKey}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 flex items-center space-x-1 transition-colors disabled:opacity-50"
                                title="立即掃描此套用產品之 CVE 弱點"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${scanningBindingId === scanKey ? 'animate-spin' : ''}`} />
                                <span>{scanningBindingId === scanKey ? '掃描中…' : '立即掃描'}</span>
                              </button>

                              <button
                                onClick={() => {
                                  setBindProductId(p.id);
                                  setBindTargetVersion(binding?.targetVersion || '');
                                  setBindEnvironment(binding?.environment || '');
                                  setBindCustomNotes(binding?.customNotes || '');
                                  setIsEditingBinding(true);
                                  setBindingModalOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 flex items-center space-x-1 transition-colors"
                                title="編輯套用版本與備註"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                                <span>編輯版本</span>
                              </button>

                              <button
                                onClick={() => handleRemoveProductBinding(binding.productId, binding.environment || '')}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                title="解除專案套用"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              );
            })()}
          </div>
        )}

        {/* SUB TAB 3: Notifications & Frequency Settings */}
        {activeDetailSubTab === 'notifications' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
            <div className="border-b border-slate-200 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center space-x-2">
                  <Bell className="w-4 h-4 text-indigo-600" />
                  <span>通知管道與頻率設定</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  設定 CVE 通知頻率與通報頻道，修改後請按「儲存設定」才會生效。產品版本更新通知已改由「系統管理 &gt; 產品版本監控」統一發送，可於「產品版本」頁檢視。
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {notifyDirty && <span className="text-[11px] font-bold text-amber-600">● 有尚未儲存的變更</span>}
                {!notifyDirty && notifySaveNotice && (
                  <span className={`text-[11px] font-bold ${notifySaveNotice.startsWith('儲存失敗') ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {notifySaveNotice.startsWith('儲存失敗') ? '' : '✔ '}{notifySaveNotice}
                  </span>
                )}
                <button
                  onClick={() => { setNotifyDraft(null); setNotifySaveNotice(null); }}
                  disabled={!notifyDirty || isSavingNotify}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  還原
                </button>
                <button
                  onClick={handleSaveNotify}
                  disabled={!notifyDirty || isSavingNotify}
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40"
                >
                  {isSavingNotify ? '儲存中...' : '儲存設定'}
                </button>
              </div>
            </div>

            <div className="space-y-6">
              {/* Independent Version / CVE notification schedules */}
              <div className="grid grid-cols-1 gap-4">
                {([
                  { kind: 'cve', title: 'CVE 漏洞通知', enabled: draft.cveNotifyEnabled, frequency: draft.cveNotifyFrequency, color: 'rose' },
                ] as const).map((setting) => (
                  <div key={setting.kind} className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-rose-600" />
                        {setting.title}
                      </span>
                      <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 cursor-pointer">
                        <span>啟用</span>
                        <span className="relative inline-flex items-center cursor-pointer">
                          <input type="checkbox" checked={setting.enabled} onChange={(e) => patchDraft({ cveNotifyEnabled: e.target.checked })} className="sr-only peer" />
                          <div className={`w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600`}></div>
                        </span>
                      </label>
                    </div>
                    <select value={setting.frequency} disabled={!setting.enabled} onChange={(e) => patchDraft({ cveNotifyFrequency: e.target.value })} className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 disabled:opacity-50">
                      <option value="REALTIME">⚡ 即時</option>
                      <option value="EVERY_15_MIN">⏱️ 每 15 分鐘</option>
                      <option value="HOURLY">🕐 每小時</option>
                      <option value="DAILY">📅 每日</option>
                      <option value="WEEKLY">📆 每週</option>
                    </select>
                    <div className="text-[10px] text-slate-500 space-y-0.5">
                      <div>上次執行：{prj.cveNotifyLastRunAt ? new Date(prj.cveNotifyLastRunAt).toLocaleString('zh-TW') : '尚未執行'}</div>
                      <div>下次執行：{prj.cveNotifyNextRunAt ? new Date(prj.cveNotifyNextRunAt).toLocaleString('zh-TW') : '等待排程計算'}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Teams Webhook Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                    <MessageSquare className="w-4 h-4 text-indigo-600" />
                    <span>Teams Webhook</span>
                  </span>

                  <div className="flex items-center space-x-3">
                    <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 cursor-pointer">
                      <span>啟用 Teams Webhook 通知</span>
                      <span className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.teamsNotifyEnabled}
                          onChange={(e) => patchDraft({ teamsNotifyEnabled: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                      </span>
                    </label>
                    <button
                      onClick={() => handleTestTeamsDispatch(prj)}
                      disabled={testingTeamsPrjId === prj.id || !prj.teamsWebhookUrl}
                      className="px-3 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center space-x-1 border border-indigo-200 transition-colors disabled:opacity-40"
                    >
                      <Send className={`w-3 h-3 ${testingTeamsPrjId === prj.id ? 'animate-bounce' : ''}`} />
                      <span>{testingTeamsPrjId === prj.id ? '推播中...' : '測試 Teams Webhook'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="block text-[11px] font-bold text-slate-600">Webhook URL</label>
                  <input
                    type="url"
                    value={draft.teamsWebhookUrl}
                    onChange={(e) => patchDraft({ teamsWebhookUrl: e.target.value })}
                    placeholder="https://company.webhook.office.com/webhookb2/..."
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500 shadow-2xs"
                  />
                </div>
              </div>

              {/* Email 通知收件人 Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                    <Mail className="w-4 h-4 text-blue-600" />
                    <span>Email 通知收件人</span>
                  </span>
                  <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 cursor-pointer">
                    <span>啟用 Email 通知</span>
                    <span className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyEmail}
                        onChange={(e) => patchDraft({ notifyEmail: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                    </span>
                  </label>
                </div>

                {draft.notifyEmail && (
                  orgUsers.filter((u) => u.email).length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      目前「使用者清單」中沒有任何使用者填寫 Email，請先前往「系統管理 &gt; 使用者管理」設定使用者 Email 後再回來勾選收件人。
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
                      {orgUsers.filter((u) => u.email).map((u) => {
                        const checked = draft.notifyEmailRecipientIds.includes(u.id);
                        return (
                          <label key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-700 cursor-pointer hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const current = draft.notifyEmailRecipientIds;
                                const next = e.target.checked ? [...current, u.id] : current.filter((id) => id !== u.id);
                                patchDraft({ notifyEmailRecipientIds: next });
                              }}
                              className="rounded border-slate-300"
                            />
                            <span className="font-bold">{u.name}</span>
                            <span className="text-slate-400">&lt;{u.email}&gt;</span>
                          </label>
                        );
                      })}
                    </div>
                  )
                )}
              </div>

              {/* CVE Thresholds Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                    <span>CVE Teams 通報條件與門檻</span>
                  </span>

                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      最低觸發 CVSS 評分: <span className="text-blue-600 font-bold">{draft.notifyMinCvss}</span>
                    </label>
                    <input
                      type="range"
                      min="0.0"
                      max="10.0"
                      step="0.5"
                      value={draft.notifyMinCvss}
                      onChange={(e) => patchDraft({ notifyMinCvss: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                    />
                  </div>

                  <div className="flex items-center pt-3">
                    <label className="flex items-center space-x-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyCisaKevOnly}
                        onChange={(e) => patchDraft({ notifyCisaKevOnly: e.target.checked })}
                        className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                      />
                      <span>僅限 CISA KEV (已遭網路利誘攻擊漏洞)</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB TAB 4: Project Product Vulnerabilities List */}
        {activeDetailSubTab === 'vulnerabilities' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
            <div className="border-b border-slate-200 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center space-x-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  <span>專案產品弱點列表</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  彙整此專案套用之 {prjRows.length} 個套用項目所涵蓋之所有 CVE 弱點、CVSS 評分與處置建議
                </p>
              </div>

              <div className="flex items-center space-x-2">
                <button onClick={() => handleManualProjectNotify(prj, 'CVE')} disabled={manualNotifyKind !== null} className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50">
                  <Send className={`w-3.5 h-3.5 ${manualNotifyKind === 'CVE' ? 'animate-pulse' : ''}`} />
                  {manualNotifyKind === 'CVE' ? '發送中...' : '手動發送 CVE 通知'}
                </button>
                <span className="px-3 py-1 rounded-xl bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                  偵測到弱點: {prjCves.length} 個
                </span>
              </div>
            </div>

            {/* Search & Severity Filter Bar */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={vulnSearchTerm}
                  onChange={(e) => setVulnSearchTerm(e.target.value)}
                  placeholder="搜尋 CVE 編號、漏洞名稱或關鍵字..."
                  className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500 shadow-2xs"
                />
              </div>

              <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar text-xs">
                {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'CISA_KEV'].map((sev) => (
                  <button
                    key={sev}
                    onClick={() => setVulnSeverityFilter(sev as any)}
                    className={`px-3 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                      vulnSeverityFilter === sev
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-white text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    {sev === 'ALL' && `全部弱點 (${prjCves.length})`}
                    {sev === 'CRITICAL' && '🔴 嚴重 (Critical)'}
                    {sev === 'HIGH' && '🟠 高風險 (High)'}
                    {sev === 'MEDIUM' && '🟡 中風險 (Medium)'}
                    {sev === 'LOW' && '🟢 低風險 (Low)'}
                    {sev === 'CISA_KEV' && '🚨 CISA KEV (已遭攻擊)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Filtered CVE list */}
            {filteredPrjCves.length === 0 ? (
              <div className="p-10 text-center text-slate-500 border border-dashed border-slate-200 rounded-2xl space-y-2">
                <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto" />
                <p className="text-sm font-bold text-slate-800">目前專案產品未發現符合條件之 CVE 弱點</p>
                <p className="text-xs text-slate-400">專案綁定之產品在目前的篩選條目下無相關漏洞威脅。</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPrjCves.map((cve) => {
                  const cvssScore = cve.cvss?.baseScore || 0;
                  const severity = cve.cvss?.severity || 'LOW';

                  let sevColor = 'bg-slate-100 text-slate-700 border-slate-200';
                  if (severity === 'CRITICAL') sevColor = 'bg-rose-50 text-rose-800 border-rose-300';
                  else if (severity === 'HIGH') sevColor = 'bg-amber-50 text-amber-800 border-amber-300';
                  else if (severity === 'MEDIUM') sevColor = 'bg-yellow-50 text-yellow-800 border-yellow-300';

                  return (
                    <div
                      key={cve.id}
                      className="border rounded-2xl p-4 shadow-2xs transition-all space-y-3 bg-slate-50/70 border-slate-200 hover:border-blue-300"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <button
                            onClick={() => onSelectCve && onSelectCve(cve.id)}
                            className="font-mono text-sm font-black text-blue-700 hover:text-blue-900 hover:underline flex items-center space-x-1"
                          >
                            <span>{cve.id}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-blue-500" />
                          </button>

                          <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${sevColor}`}>
                            CVSS {cvssScore} ({severity})
                          </span>

                          {cve.cisaKev && (
                            <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200 flex items-center space-x-1">
                              <Zap className="w-3 h-3 text-purple-600" />
                              <span>CISA KEV 已遭威脅者利用</span>
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-slate-400 font-mono">
                          發布日期: {cve.publishedDate || '最近'}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-xs">
                          <span className="font-bold text-slate-800 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 shadow-2xs">
                            受影響產品: {cve.productName}
                          </span>
                          {cve.vendorName && (
                            <span className="text-slate-500 font-semibold">({cve.vendorName})</span>
                          )}
                        </div>

                        <p className="text-xs text-slate-700 leading-relaxed">{cve.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Resolve Ticket Modal */}
        {resolvingTicket && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-md overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl my-auto">
              <div className="p-5 sm:p-6 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="p-3 bg-emerald-600/30 border border-emerald-400/30 rounded-2xl text-emerald-300">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="hidden">
                    <div className="font-mono text-xs font-bold text-emerald-300">{resolvingTicket.ticketNo}</div>
                    <h3 className="text-lg font-bold mt-0.5">填寫處理說明並標記為已解決</h3>
                  </div>
                </div>
                <button onClick={() => { setResolvingTicket(null); setResolutionNoteInput(''); }} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-1">
                  <div className="text-[11px] font-bold text-slate-500">工單主題</div>
                  <div className="text-sm font-extrabold text-slate-900">{resolvingTicket.title}</div>
                  <div className="text-xs text-slate-500">專案：{resolvingTicket.projectName}　負責人：{resolvingTicket.assigneeName}</div>
                </div>

                <label className="block text-sm font-bold text-slate-800">
                  處理說明 <span className="text-rose-600">*</span>
                  <textarea
                    autoFocus
                    rows={7}
                    value={resolutionNoteInput}
                    onChange={(e) => setResolutionNoteInput(e.target.value)}
                    placeholder={'請完整記錄實際處置內容，例如：\n1. 已升級至安全版本\n2. 已套用安全修補或調整設定\n3. 已完成服務與弱點複測\n4. 複測結果及相關佐證'}
                    className="mt-2 w-full border border-slate-300 rounded-2xl px-4 py-3 text-sm font-normal leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 resize-y"
                  />
                  <span className="mt-1.5 block text-[11px] font-normal text-slate-500">此說明將顯示於工單列表與詳細資訊，並保留作為結案稽核紀錄。</span>
                </label>

                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                  確認後，工單狀態將變更為「已解決」，並記錄完成時間。後續仍可於工單外層執行結案、編輯或查看詳細資訊。
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button onClick={() => { setResolvingTicket(null); setResolutionNoteInput(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-100">取消</button>
                <button onClick={submitResolveTicket} disabled={!resolutionNoteInput.trim()} className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  確認已解決
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Edit Ticket Modal */}
        {editingTicket && (
          <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 border border-slate-200">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-slate-900 flex items-center gap-2"><Edit2 className="w-5 h-5 text-blue-600" />編輯修補工單 {editingTicket.ticketNo}</h3>
                <button onClick={() => setEditingTicket(null)}><X className="w-5 h-5 text-slate-500" /></button>
              </div>
              <label className="block text-xs font-bold text-slate-700">工單標題 *
                <input value={editingTicket.title} onChange={(e) => setEditingTicket({ ...editingTicket, title: e.target.value })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs font-bold text-slate-700">優先級
                  <select value={editingTicket.priority} onChange={(e) => setEditingTicket({ ...editingTicket, priority: e.target.value as TicketPriority })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal">
                    <option value="CRITICAL">CRITICAL</option><option value="HIGH">HIGH</option><option value="MEDIUM">MEDIUM</option><option value="LOW">LOW</option>
                  </select>
                </label>
                <label className="text-xs font-bold text-slate-700">SLA（小時）
                  <input type="number" min="1" value={editingTicket.slaHours} onChange={(e) => setEditingTicket({ ...editingTicket, slaHours: Number(e.target.value) })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
                </label>
                <label className="text-xs font-bold text-slate-700">負責人 *
                  <input value={editingTicket.assigneeName} onChange={(e) => setEditingTicket({ ...editingTicket, assigneeName: e.target.value })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
                </label>
              </div>
              <label className="block text-xs font-bold text-slate-700">威脅摘要
                <textarea rows={3} value={editingTicket.executiveSummary} onChange={(e) => setEditingTicket({ ...editingTicket, executiveSummary: e.target.value })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
              </label>
              <label className="block text-xs font-bold text-slate-700">處置／權宜方案
                <textarea rows={3} value={editingTicket.mitigationPlan} onChange={(e) => setEditingTicket({ ...editingTicket, mitigationPlan: e.target.value })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
              </label>
              {(editingTicket.status === 'RESOLVED' || editingTicket.status === 'CLOSED') && (
                <label className="block text-xs font-bold text-slate-700">處理說明 *
                  <textarea rows={3} value={editingTicket.resolutionNote || ''} onChange={(e) => setEditingTicket({ ...editingTicket, resolutionNote: e.target.value })} className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setEditingTicket(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">取消</button>
                <button onClick={handleSaveTicket} className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs">儲存變更</button>
              </div>
            </div>
          </div>
        )}

        {/* Waive Ticket Modal */}
        {waivingTicket && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4 border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                  <ShieldCheck className="w-5 h-5 text-purple-600" />
                  <span>專案資安工單「豁免 (WAIVED)」申請記錄</span>
                </h3>
                <button onClick={() => setWaivingTicket(null)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <span className="text-slate-500 font-semibold block">工單編號與主題:</span>
                  <span className="font-bold text-slate-900">
                    [{waivingTicket.ticketNo}] {waivingTicket.title}
                  </span>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    豁免原因說明 <span className="text-rose-500">*</span> (如隔離網路環境、部署補償控制)
                  </label>
                  <textarea
                    rows={3}
                    value={waiveReasonInput}
                    onChange={(e) => setWaiveReasonInput(e.target.value)}
                    placeholder="例：該系統位於實體隔離網路 (Air-gapped network)，並已於 WAF 前端套用特殊檢視規則，無直接被利用風險。"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 focus:outline-none focus:border-purple-600 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">審核核准人員/單位</label>
                  <input
                    type="text"
                    value={waivedByInput}
                    onChange={(e) => setWaivedByInput(e.target.value)}
                    placeholder="例：資訊安全委員會 / 專案資安官"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-purple-600"
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-200">
                <button
                  onClick={() => setWaivingTicket(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
                >
                  取消
                </button>
                <button
                  onClick={submitWaiveTicket}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-sm"
                >
                  確認標記為豁免
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Product Binding Modal */}
        {bindingModalOpen && (() => {
          const envs = prj.deploymentEnvironments || [];
          const availableProducts = products.filter((p) => !bindRows.some((r) => r.productId === p.id));
          const pickerValue = availableProducts.some((p) => p.id === bindProductId) ? bindProductId : '';
          const filledCount = bindRows.reduce((n, r) => n + envs.filter((e) => (r.versions[e] || '').trim()).length, 0);
          return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
            <div className={`bg-white rounded-2xl w-full p-6 shadow-xl space-y-4 border border-slate-200 max-h-[90vh] overflow-y-auto ${isEditingBinding ? 'max-w-md' : 'max-w-4xl'}`}>
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                  <Layers className="w-5 h-5 text-blue-600" />
                  <span>套用產品與特定版本至【{prj.name}】</span>
                </h3>
                <button onClick={() => setBindingModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {isEditingBinding ? (
                <div className="space-y-4 text-xs">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">監控產品</label>
                    <select
                      value={bindProductId}
                      disabled
                      className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 cursor-not-allowed"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">產品於新增套用時決定，如需變更請解除套用後重新新增。</p>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      此專案特定套用版本號 (Target Version) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={bindTargetVersion}
                      onChange={(e) => setBindTargetVersion(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">部署環境 (Environment)</label>
                    <select
                      disabled
                      value={bindEnvironment}
                      className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 cursor-not-allowed"
                    >
                      {environmentOptions.map((env) => (
                        <option key={env} value={env}>
                          {env}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">部署環境於新增套用時決定，如需變更請解除套用後重新新增。</p>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">自訂備註 / 資產註記</label>
                    <input
                      type="text"
                      value={bindCustomNotes}
                      onChange={(e) => setBindCustomNotes(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-bold text-slate-800">加入產品</label>
                    <select
                      value={pickerValue}
                      onChange={(e) => setBindProductId(e.target.value)}
                      className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 min-w-64 focus:outline-none focus:border-blue-600"
                    >
                      <option value="" disabled>
                        {availableProducts.length === 0 ? '（已全部加入）' : '請選擇產品'}
                      </option>
                      {availableProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!pickerValue}
                      onClick={() => addBindRow(pickerValue)}
                      className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold flex items-center space-x-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>加入</span>
                    </button>
                  </div>

                  {envs.length === 0 ? (
                    <p className="p-3 text-[11px] text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      尚未設定部署環境，請先至「部署環境設定」頁籤新增。
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 font-extrabold border-b border-slate-200 text-slate-700">
                          <tr>
                            <th className="px-3 py-2 text-left w-48">產品</th>
                            {envs.map((env) => (
                              <th key={env} className="px-3 py-2 text-left">{env}</th>
                            ))}
                            <th className="px-3 py-2 text-left w-48">備註</th>
                            <th className="px-3 py-2 w-10"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {bindRows.length === 0 && (
                            <tr>
                              <td colSpan={envs.length + 3} className="px-3 py-6 text-center text-slate-400">
                                尚未加入產品，請先於上方選擇
                              </td>
                            </tr>
                          )}
                          {bindRows.map((row, idx) => {
                            const prod = products.find((p) => p.id === row.productId);
                            return (
                              <tr key={row.productId} className="align-top">
                                <td className="px-3 py-2 font-extrabold text-slate-900">{prod?.name || row.productId}</td>
                                {envs.map((env) => {
                                  const exists = (prj.productBindings || []).some(
                                    (b) => b.productId === row.productId && (b.environment || '') === env
                                  );
                                  return (
                                    <td key={env} className="px-2 py-2">
                                      <input
                                        type="text"
                                        value={row.versions[env] || ''}
                                        placeholder="—"
                                        onChange={(e) =>
                                          setBindRows(
                                            bindRows.map((r, i) =>
                                              i === idx ? { ...r, versions: { ...r.versions, [env]: e.target.value } } : r
                                            )
                                          )
                                        }
                                        className="w-24 bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                                      />
                                      {exists && <div className="text-[10px] text-amber-600 mt-0.5">已存在，將更新</div>}
                                    </td>
                                  );
                                })}
                                <td className="px-2 py-2">
                                  <input
                                    type="text"
                                    value={row.notes}
                                    onChange={(e) =>
                                      setBindRows(bindRows.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r)))
                                    }
                                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-slate-900 focus:outline-none focus:border-blue-600"
                                  />
                                </td>
                                <td className="px-2 py-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setBindRows(bindRows.filter((_, i) => i !== idx))}
                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                    title="移除此列"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400">
                    各格填入該環境的套用版本號；留空表示不套用到該環境。「已存在，將更新」代表該產品在該環境已有設定，送出後會覆蓋版本。
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-xs text-slate-500">
                  {isEditingBinding ? '' : `${bindRows.length} 個產品，共 ${filledCount} 筆套用設定將被建立/更新`}
                </span>
                <div className="flex space-x-2">
                  <button
                    onClick={() => setBindingModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleAddProductBinding}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm"
                  >
                    確認套用到專案
                  </button>
                </div>
              </div>
            </div>
          </div>
          );
        })()}
        {/* Work Order Detail Modal */}
        {selectedTicket && (
          <TicketDetailModal
            ticket={selectedTicket}
            onClose={() => setSelectedTicket(null)}
            onUpdateStatus={handleUpdateTicketStatus}
          />
        )}

        {/* ASSIGN TICKET MODAL (指派安全性修補工單彈窗) */}
        {assignModalOpen && assignTarget && activeProjectDetail && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5 border border-slate-200 my-8">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                    <Send className="w-5 h-5 text-indigo-600" />
                    <span>安全性修補指派與工單生成 (Assign Ticket)</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    目標專案：<span className="font-bold text-slate-800">{activeProjectDetail.name} ({activeProjectDetail.code})</span>
                  </p>
                </div>
                <button onClick={() => setAssignModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Target Item Summary Box */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                {assignTarget.type === 'PRODUCT' && assignTarget.product && (
                  <div>
                    <div className="flex items-center justify-between font-bold text-slate-900 text-sm">
                      <span>修補標的產品：{assignTarget.product.name}</span>
                      <span className="text-xs text-indigo-600 font-mono bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-md">
                        {assignTarget.currentVer} ➜ {assignTarget.recommendedVer}
                      </span>
                    </div>
                    <div className="text-slate-500 text-[11px] mt-1 flex items-center space-x-3">
                      <span>涵蓋 CVE 漏洞數: {assignTarget.product.detectedCveCount} 個</span>
                    </div>
                  </div>
                )}

                {assignTarget.type === 'CVE' && assignTarget.cve && (
                  <div>
                    <div className="flex items-center justify-between font-bold text-slate-900 text-sm">
                      <span className="font-mono text-rose-700">{assignTarget.cve.id}</span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                        CVSS {assignTarget.cve.cvss?.baseScore || 0} ({assignTarget.cve.cvss?.severity || 'HIGH'})
                      </span>
                    </div>
                    <p className="text-slate-700 text-xs mt-1 line-clamp-2">{assignTarget.cve.description}</p>
                    <div className="text-slate-500 text-[11px] mt-1">
                      受影響軟體資產：<span className="font-semibold text-slate-800">{assignTarget.cve.productName}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Form */}
              <form onSubmit={(e) => { e.preventDefault(); handleConfirmAssignTicket(); }} className="space-y-4 text-xs">
                {/* Ticket Title */}
                <div>
                  <label className="block font-bold text-slate-800 mb-1">修補工單主旨 (Title)</label>
                  <input
                    type="text"
                    required
                    value={assignCustomTitle}
                    onChange={(e) => setAssignCustomTitle(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                {/* Assignee Selection (選擇專案成員或自訂指派對象) */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-slate-800 text-xs block">選擇指派對象 (Assignee)</label>
                    <span className="text-[11px] text-slate-500">快速選取專案主要負責人或輸入自訂成員</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAssigneeType('OWNER');
                        setAssigneeName(activeProjectDetail.ownerName || '專案負責人');
                        setAssigneeEmail('');
                      }}
                      className={`p-2.5 rounded-xl border text-left flex items-center space-x-2 transition-all ${
                        assigneeType === 'OWNER'
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-bold shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="truncate">
                        <div className="text-xs">{activeProjectDetail.ownerName || '專案負責人'} (主要負責人)</div>
                        <div className="text-[10px] text-slate-500 truncate">使用專案 Teams Webhook 通知</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAssigneeType('CUSTOM');
                      }}
                      className={`p-2.5 rounded-xl border text-left flex items-center space-x-2 transition-all ${
                        assigneeType === 'CUSTOM'
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-bold shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <User className="w-4 h-4 text-slate-600 shrink-0" />
                      <div>
                        <div className="text-xs">自訂指派人員</div>
                        <div className="text-[10px] text-slate-500">自行填寫負責人員姓名</div>
                      </div>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 pt-1">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">指派人員姓名</label>
                      <input
                        type="text"
                        required
                        value={assigneeName}
                        onChange={(e) => setAssigneeName(e.target.value)}
                        placeholder="例：張工程師"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-indigo-600"
                      />
                    </div>
                  </div>
                </div>

                {/* Priority & SLA Hours */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">工單優先等級 (Priority)</label>
                    <select
                      value={assignPriority}
                      onChange={(e) => setAssignPriority(e.target.value as TicketPriority)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-900 focus:outline-none focus:border-indigo-600"
                    >
                      <option value="CRITICAL">🔴 CRITICAL (緊急 - 24 小時內)</option>
                      <option value="HIGH">🟠 HIGH (高風險 - 72 小時內)</option>
                      <option value="MEDIUM">🟡 MEDIUM (中風險 - 7 天內)</option>
                      <option value="LOW">🟢 LOW (低風險 - 15 天內)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">SLA 處理期限 (小時)</label>
                    <input
                      type="number"
                      min={1}
                      value={assignSlaHours}
                      onChange={(e) => setAssignSlaHours(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                {/* Standard ticket guidance info box */}
                <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center space-x-1.5 text-xs font-bold text-indigo-900">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                    <span>建立工單時自動帶入標準修補資訊</span>
                  </div>
                  <p className="text-[11px] text-indigo-800 leading-relaxed">
                    系統會將該修補項目寫入專案工單，並帶入執行摘要、根因分析、修補處置步驟、緩和措施與資安掃描複測核驗方式。
                  </p>
                </div>

                {/* Action Buttons */}
                {/* Customer & Contact Block */}
                <CustomerContactFields
                  customerName={formCustomerName}
                  onCustomerName={setFormCustomerName}
                  contacts={formContacts}
                  onContacts={setFormContacts}
                />

                <div className="flex justify-end space-x-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setAssignModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs hover:bg-slate-200 transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingTicket}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all flex items-center space-x-1.5 disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${isCreatingTicket ? 'animate-spin' : ''}`} />
                    <span>{isCreatingTicket ? '寫入工單中...' : '確認派發工單'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Project Edit Modal in Level 2 */}
        {isCreating && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl space-y-5 border border-slate-200 my-8">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                  <FolderKanban className="w-5 h-5 text-blue-600" />
                  <span>{editingProject ? '編輯專案邊界與通報設定' : '建立全新專案'}</span>
                </h3>
                <button onClick={() => setIsCreating(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveProject} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      專案代號 (Code) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formCode}
                      onChange={(e) => setFormCode(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">所屬部門</label>
                    <select
                      value={formDepartment}
                      onChange={(e) => setFormDepartment(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value="">請選擇部門</option>
                      {departmentOptions.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    專案名稱 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder=""
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">專案功能簡述</label>
                  <textarea
                    rows={2}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="說明此專案的核心技術架構與風險衝擊..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>

                {/* Responsible Owner Block */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">專案經理</label>
                      <select
                        value={formOwnerName}
                        onChange={(e) => setFormOwnerName(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                      >
                        <option value="">請選擇專案經理</option>
                        {projectManagerOptions.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>

                  </div>
                </div>

                {/* Customer & Contact Block */}
                <CustomerContactFields
                  customerName={formCustomerName}
                  onCustomerName={setFormCustomerName}
                  contacts={formContacts}
                  onContacts={setFormContacts}
                />

                <div className="flex justify-end space-x-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm"
                  >
                    {isSubmitting ? '儲存中...' : '確認儲存專案'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER LEVEL 1: PROJECTS SUMMARY LIST PAGE (專案摘要清單第一頁)
  // =========================================================================
  return (
    <div className="space-y-6 animate-fade-in">
      {/* Level 1 Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs">
        <div>
          <div className="flex items-center space-x-2">
            <span className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
              <FolderKanban className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">專案管理 (Project Management)</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            第一頁展示各專案名稱、負責人、套用產品、通知方式與通知頻率摘要。點選專案名稱即可進入詳細情報與設定。
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 transition-all shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>新增專案</span>
          </button>
        </div>
      </div>


      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="搜尋專案名稱、代號或負責人..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>

        <div className="flex items-center space-x-2 overflow-x-auto w-full sm:w-auto no-scrollbar">
          <span className="text-xs font-bold text-slate-500 shrink-0">部門篩選:</span>
          <button
            onClick={() => setSelectedDept('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shrink-0 ${
              selectedDept === 'ALL'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            全部部門 ({projects.length})
          </button>

          {departments.map((dept) => (
            <button
              key={dept}
              onClick={() => setSelectedDept(dept)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shrink-0 ${
                selectedDept === dept
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {dept}
            </button>
          ))}

          <div className="ml-3 flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 shrink-0">
            {([['list', '☰ 清單'], ['card', '▦ 卡片']] as const).map(([m, label]) => (
              <button
                key={m}
                onClick={() => {
                  setViewMode(m);
                  localStorage.setItem('prjViewMode', m);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  viewMode === m ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Level 1 Summary Cards Grid */}
      {filteredProjects.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-slate-500 space-y-3">
          <FolderKanban className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">未找到符合條件的專案</p>
          <p className="text-xs text-slate-400">點擊【新增專案】按鈕即可開始建立。</p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold">
              <tr>
                {([
                  ['代號', 'code'],
                  ['專案名稱', 'name'],
                  ['部門', 'dept'],
                  ['負責人', 'owner'],
                  ['客戶', 'cust'],
                  ['產品', 'n'],
                  ['通知', ''],
                  ['頻率', ''],
                  ['建立時間', 'date'],
                  ['', ''],
                ] as const).map(([label, key], i) => (
                  <th
                    key={i}
                    onClick={key ? () => toggleSort(key) : undefined}
                    className={`px-3 py-2.5 text-left whitespace-nowrap ${key ? 'cursor-pointer hover:text-blue-700 select-none' : ''}`}
                  >
                    {label}
                    {key && prjSort?.key === key && (prjSort.dir === 'asc' ? ' ▲' : ' ▼')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedProjects.map((prj) => {
                const prjBindings = prj.productBindings || [];
                const freqBadge = getFrequencyLabel(prj.notifyFrequency);
                const teamsOn = prj.teamsNotifyEnabled !== false && !!prj.teamsWebhookUrl;
                const mailCount = prj.notifyEmail ? prj.notifyEmailRecipientIds?.length || 0 : 0;
                const expanded = !!expandedPrj[prj.id];
                return (
                  <React.Fragment key={prj.id}>
                    <tr
                      className="hover:bg-blue-50/40 cursor-pointer"
                      onClick={() => setExpandedPrj({ ...expandedPrj, [prj.id]: !expanded })}
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                          {prj.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveProjectDetail(prj);
                            setActiveDetailSubTab('general');
                          }}
                          className="font-extrabold text-blue-700 hover:text-blue-900 hover:underline text-left"
                        >
                          {prj.name} ›
                        </button>
                      </td>
                      <td className="px-3 py-2.5">{prj.department || '—'}</td>
                      <td className="px-3 py-2.5 font-semibold">{prj.ownerName}</td>
                      <td className="px-3 py-2.5 text-slate-500">{prj.customerName || '—'}</td>
                      <td className="px-3 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold whitespace-nowrap">
                          {prjBindings.length} {expanded ? '▴' : '▾'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap space-x-1">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${teamsOn ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-400'}`}>
                          Teams
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${mailCount > 0 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-400'}`}>
                          Email{mailCount > 0 ? ` ${mailCount}` : ''}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`font-bold px-2 py-0.5 rounded-md border ${freqBadge.bg}`}>{freqBadge.label}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap">
                        {new Date(prj.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProject(prj.id, prj.name);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100"
                          title="刪除專案"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-slate-50">
                        <td colSpan={10} className="px-6 py-3 space-y-2">
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                            <span>CVE 通知門檻：CVSS ≥ {prj.notifyMinCvss ?? 7}</span>
                            {contactsOf(prj).length > 0 && (
                              <span>窗口：{contactsOf(prj).map(formatContact).join('、')}</span>
                            )}
                            {prj.description && <span>描述：{prj.description}</span>}
                          </div>
                          {prjBindings.length === 0 ? (
                            <span className="text-[11px] text-slate-400">未綁定產品</span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {prjBindings.map((b) => (
                                <span
                                  key={`${b.productId}::${b.environment || ''}`}
                                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 font-mono text-[11px] font-bold text-slate-800"
                                >
                                  {b.productName}
                                  {b.environment && <span className="text-slate-400 font-semibold"> [{b.environment}]</span>}
                                  {b.targetVersion && <span className="text-blue-600 font-semibold"> ({b.targetVersion})</span>}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {pagedProjects.map((prj) => {
            const prjBindings = prj.productBindings || [];
            const freqBadge = getFrequencyLabel(prj.notifyFrequency);

            return (
              <div
                key={prj.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs hover:shadow-md hover:border-blue-300 transition-all flex flex-col justify-between space-y-4"
              >
                {/* Header Section */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                          {prj.code}
                        </span>
                        <span className="text-xs font-semibold text-slate-500 flex items-center space-x-1">
                          <Building2 className="w-3 h-3 text-slate-400" />
                          <span>{prj.department || '內部事業群'}</span>
                        </span>
                      </div>

                      {/* Click Project Name to Enter Level 2 Page */}
                      <button
                        onClick={() => {
                          setActiveProjectDetail(prj);
                          setActiveDetailSubTab('general');
                        }}
                        className="text-left group flex items-center space-x-1.5 focus:outline-none"
                      >
                        <h3 className="text-base font-extrabold text-blue-700 group-hover:text-blue-900 group-hover:underline transition-all">
                          {prj.name}
                        </h3>
                        <ChevronRight className="w-4 h-4 text-blue-500 group-hover:translate-x-1 transition-transform" />
                      </button>
                    </div>

                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => handleDeleteProject(prj.id, prj.name)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 transition-colors"
                        title="刪除專案"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 line-clamp-2">{prj.description || '無描述'}</p>

                  {/* Summary Block 1: 負責人 */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-700 border-b border-slate-200 pb-1.5">
                      <span className="flex items-center space-x-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                        <span>專案負責人 (Owner)</span>
                      </span>
                      <span className="font-extrabold text-slate-900">{prj.ownerName}</span>
                    </div>

                    {prj.customerName && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">客戶:</span>
                        <span className="font-bold text-slate-800">{prj.customerName}</span>
                      </div>
                    )}
                    {contactsOf(prj).length > 0 && (
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="text-slate-500">窗口:</span>
                        <span className="font-bold text-slate-800 truncate" title={contactsOf(prj).map(formatContact).join('、')}>
                          {formatContact(contactsOf(prj)[0])}
                          {contactsOf(prj).length > 1 && ` 等 ${contactsOf(prj).length} 位`}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">CVE 通知門檻:</span>
                      <span className="font-bold text-amber-700">CVSS ≥ {prj.notifyMinCvss ?? 7}</span>
                    </div>
                  </div>

                  {/* Summary Block 2: 套用產品與特定版本 */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-700 font-semibold border-b border-slate-200 pb-1.5">
                      <span className="flex items-center space-x-1.5">
                        <Layers className="w-3.5 h-3.5 text-indigo-600" />
                        <span>套用產品 (特定版本)</span>
                      </span>
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                        共 {prjBindings.length} 個套用
                      </span>
                    </div>

                    {prjBindings.length === 0 ? (
                      <span className="text-[11px] text-slate-400">未綁定產品</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {prjBindings.map((binding) => {
                          const versionTag = binding.targetVersion;
                          return (
                            <span
                              key={`${binding.productId}::${binding.environment || ''}`}
                              className="px-2 py-1 rounded-lg bg-white border border-slate-200 font-mono text-[11px] font-bold text-slate-800 flex items-center space-x-1 shadow-2xs"
                            >
                              <span>{binding.productName}</span>
                              {binding.environment && <span className="text-slate-400 font-semibold">[{binding.environment}]</span>}
                              {versionTag && <span className="text-blue-600 font-semibold">({versionTag})</span>}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Summary Block 3: 通知方式 & 通知頻率 */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                      <span className="font-semibold text-slate-700 flex items-center space-x-1.5">
                        <Bell className="w-3.5 h-3.5 text-amber-500" />
                        <span>通知管道與門檻</span>
                      </span>

                      <div className="flex items-center space-x-1">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            prj.teamsNotifyEnabled !== false && prj.teamsWebhookUrl
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {prj.teamsNotifyEnabled !== false && prj.teamsWebhookUrl ? 'Teams 已啟用' : 'Teams 未啟用'}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${prj.notifyEmail && (prj.notifyEmailRecipientIds?.length || 0) > 0 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-400'}`}>
                          {prj.notifyEmail && (prj.notifyEmailRecipientIds?.length || 0) > 0 ? `Email ${prj.notifyEmailRecipientIds!.length} 位` : 'Email 未設定'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 font-medium">通知頻率:</span>
                      <span className={`font-bold px-2 py-0.5 rounded-md border ${freqBadge.bg}`}>
                        {freqBadge.label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Bottom CTA */}
                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">建立時間: {new Date(prj.createdAt).toLocaleDateString()}</span>

                  <div className="flex items-center space-x-2">

                    <button
                      onClick={() => {
                        setActiveProjectDetail(prj);
                        setActiveDetailSubTab('general');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs flex items-center space-x-1 transition-all border border-blue-200"
                    >
                      <span>進入專案詳細頁</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {filteredProjects.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            共 {filteredProjects.length} 筆，第 {(currentPage - 1) * pageSize + 1}–
            {Math.min(currentPage * pageSize, filteredProjects.length)} 筆
          </span>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1">
              每頁
              <select
                value={pageSize}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setPageSize(n);
                  localStorage.setItem('prjPageSize', String(n));
                }}
                className="border border-slate-300 rounded-lg px-2 py-1 font-bold text-slate-700 bg-white"
              >
                {[20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              筆
            </label>
            <div className="flex items-center gap-1 font-bold">
              <button
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                上一頁
              </button>
              <span className="px-2">
                {currentPage} / {totalPages}
              </span>
              <button
                disabled={currentPage >= totalPages}
                onClick={() => setPage(currentPage + 1)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                下一頁
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT PROJECT MODAL */}
      {isCreating && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl space-y-5 border border-slate-200 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                <FolderKanban className="w-5 h-5 text-blue-600" />
                <span>{editingProject ? '編輯專案邊界與通報設定' : '建立全新專案'}</span>
              </h3>
              <button onClick={() => setIsCreating(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProject} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    專案代號 (Code) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">所屬部門</label>
                  <select
                    value={formDepartment}
                    onChange={(e) => setFormDepartment(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                  >
                    <option value="">請選擇部門</option>
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  專案名稱 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder=""
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">專案功能簡述</label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="說明此專案的核心技術架構與風險衝擊..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              {/* Responsible Owner Block */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">專案經理</label>
                    <select
                      value={formOwnerName}
                      onChange={(e) => setFormOwnerName(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value="">請選擇專案經理</option>
                      {projectManagerOptions.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                </div>
              </div>

              {/* Customer & Contact Block */}
              <CustomerContactFields
                customerName={formCustomerName}
                onCustomerName={setFormCustomerName}
                contacts={formContacts}
                onContacts={setFormContacts}
              />

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm"
                >
                  {isSubmitting ? '儲存中...' : '確認儲存專案'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WORK ORDER DETAIL MODAL */}
      {selectedTicket && (
        <TicketDetailModal
          ticket={selectedTicket}
          onClose={() => setSelectedTicket(null)}
          onUpdateStatus={handleUpdateTicketStatus}
        />
      )}
    </div>
  );
};

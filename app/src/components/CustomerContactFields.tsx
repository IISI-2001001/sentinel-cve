import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Project, ProjectContact } from '../types';

const inputCls =
  'w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600';

/** 取得專案的窗口清單；舊資料只有單一 contactName/contactEmail 時自動轉成一筆。 */
export function contactsOf(prj: Pick<Project, 'contacts' | 'contactName' | 'contactEmail'>): ProjectContact[] {
  if (prj.contacts && prj.contacts.length > 0) return prj.contacts;
  if (prj.contactName || prj.contactEmail) return [{ name: prj.contactName || '', email: prj.contactEmail || '' }];
  return [];
}

export function formatContact(c: ProjectContact): string {
  return [c.name, c.email && `<${c.email}>`].filter(Boolean).join(' ');
}

interface Props {
  customerName: string;
  onCustomerName: (v: string) => void;
  contacts: ProjectContact[];
  onContacts: (v: ProjectContact[]) => void;
}

export const CustomerContactFields: React.FC<Props> = ({ customerName, onCustomerName, contacts, onContacts }) => {
  const update = (i: number, patch: Partial<ProjectContact>) =>
    onContacts(contacts.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
      <div>
        <label className="block font-semibold text-slate-700 mb-1">客戶名稱</label>
        <input type="text" value={customerName} onChange={(e) => onCustomerName(e.target.value)} className={inputCls} />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="block font-semibold text-slate-700">窗口（可多位，每位可填備註）</label>
          <button
            type="button"
            onClick={() => onContacts([...contacts, { name: '', email: '', note: '' }])}
            className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-bold inline-flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增窗口</span>
          </button>
        </div>
        {contacts.length === 0 && <p className="text-slate-400">尚未新增窗口。</p>}
        {contacts.map((c, i) => (
          <div key={i} className="bg-white border border-slate-200 rounded-xl p-2 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
              <input
                type="text"
                placeholder="窗口姓名"
                value={c.name}
                onChange={(e) => update(i, { name: e.target.value })}
                className={inputCls}
              />
              <input
                type="email"
                placeholder="窗口 Mail"
                value={c.email}
                onChange={(e) => update(i, { email: e.target.value })}
                className={inputCls}
              />
              <button
                type="button"
                title="移除此窗口"
                onClick={() => onContacts(contacts.filter((_, idx) => idx !== i))}
                className="p-2 rounded-lg hover:bg-red-50 text-red-600 justify-self-end"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={2}
              placeholder="備註（例如：上班時段、聯絡注意事項）"
              value={c.note || ''}
              onChange={(e) => update(i, { note: e.target.value })}
              className={inputCls}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

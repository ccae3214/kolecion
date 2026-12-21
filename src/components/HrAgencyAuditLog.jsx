"use client";

import { useLanguage } from '@/context/LanguageContext';
import { AGENCY_AUDIT_ACTIONS } from '@/lib/hr-agency-audit-core';
import { normalizeAgencyAuditRow } from '@/lib/hr-activity-log-shared';
import { copyFor } from '@/lib/language';
import HrActivityLog from './HrActivityLog';

// 仲介機構的操作紀錄（該機構的仲介管理者看自己的；系統管理者在管理後台用 agencyId 查指定機構）。
// 清單本體是共用的 HrActivityLog，這裡只給來源設定；「系統管理員代辦」是獨立的身分標記，
// 不能和「該機構的仲介管理者」混在一起（normalizeAgencyAuditRow 分開標）。
const COPY = {
  zh: {
    title: '操作紀錄', lead: '這裡記錄貴機構成員在系統中的新增、修改、刪除與上傳操作，最新的在最上面。紀錄只有貴機構的仲介管理者可以查看，無法修改或刪除。',
    member: '操作人員', all: '全部成員', menu: '操作類型', allActions: '全部操作', searchPlaceholder: '輸入人員、對象或內容關鍵字',
    admin: '機構管理者', systemAdmin: '系統管理員代辦',
    forbidden: '只有該仲介機構的仲介管理者或系統管理者可以查看操作紀錄。',
  },
  en: {
    title: 'Activity log', lead: 'This log records the create, edit, delete and upload actions taken by members of your agency. The newest entries are first. Only your agency administrators can view it, and entries cannot be edited or deleted.',
    member: 'Member', all: 'All members', menu: 'Action type', allActions: 'All actions', searchPlaceholder: 'Member, target or keyword',
    admin: 'Agency admin', systemAdmin: 'System admin (delegated)',
    forbidden: 'Only administrators of this agency or system administrators can view the activity log.',
  },
};

export default function HrAgencyAuditLog({ agencyId = null }) {
  const { lang } = useLanguage();
  const language = lang === 'zh' ? 'zh' : 'en';
  const t = copyFor(COPY, lang);
  return <HrActivityLog
    variant="plain" className="hr-member-card"
    title={t.title} lead={t.lead}
    endpoint="/api/hr/agency-audit"
    fixedParams={agencyId ? { agencyId: String(agencyId) } : {}}
    forbiddenText={t.forbidden}
    filters={[
      { key: 'actor', param: 'actor', label: t.member, allLabel: t.all, optionsFrom: 'actors' },
      { key: 'action', param: 'action', label: t.menu, allLabel: t.allActions, options: Object.entries(AGENCY_AUDIT_ACTIONS).map(([value, label]) => ({ value, label: label[language] })) },
      { key: 'q', param: 'q', type: 'search', placeholder: t.searchPlaceholder },
    ]}
    normalize={(row, rowLanguage) => normalizeAgencyAuditRow(row, rowLanguage, t)}
  />;
}

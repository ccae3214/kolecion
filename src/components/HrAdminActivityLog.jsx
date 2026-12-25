"use client";

import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import {
  adminActivitySources,
  normalizeAdminAuditRow,
  normalizeCaseActivityRow,
  normalizeOrganizationAuditRow,
} from '@/lib/hr-activity-log-shared';
import HrActivityLog from './HrActivityLog';
import HrEmployerActivityLog from './HrEmployerActivityLog';
import HrSystemStatus from './HrSystemStatus';
import HrOnlineMembers from './HrOnlineMembers';
import styles from './HrActivityLog.module.css';

// 管理員操作紀錄頁（第二輪第 14 項）：原四面板（系統管理員／仲介與訓練中心／雇主／
// 人力案件操作歷程）合一成「來源篩選 chips＋一份清單」，機構面板的仲介／訓練中心
// 下拉拆成兩個來源。各來源打的 API、參數與可見範圍不變（後端驗證）；雇主來源直接用
// 雇主本人那份實作（HrEmployerActivityLog），不再有第二份雇主紀錄元件。
// 非管理員（仲介管理者）只看得到案件歷程，沒有 chips，範圍與合併前相同。
// 切換來源時已看過的來源保留掛載（隱藏），篩選與已載入的列不會遺失。
const COPY = {
  zh: {
    sourceLabel: '紀錄來源',
    chips: { admin: '系統管理員', agency: '仲介機構', training: '訓練中心', employer: '雇主', case: '案件歷程', online: '線上會員', system: '系統狀態' },
    adminTitle: '系統管理員操作紀錄',
    adminLead: '記錄是哪一位系統管理員對雇主、工作者、仲介、會員與案件做了什麼操作。',
    adminSearchPlaceholder: '人員、對象或操作內容',
    agencyTitle: '仲介機構操作紀錄',
    agencyLead: '系統管理員可查閱所有仲介機構的紀錄；機構成員仍依原有權限查看自己的紀錄。',
    agencySearchPlaceholder: '機構、人員、對象或操作內容',
    trainingTitle: '訓練中心操作紀錄',
    trainingLead: '系統管理員可查閱所有訓練中心的紀錄；訓練中心仍依原有權限查看自己的紀錄。',
    trainingSearchPlaceholder: '機構、人員、對象或操作內容',
    caseTitle: '人力案件操作歷程',
    caseLead: '文件審核、進度變更與文件存取都會記錄在這裡。',
    actor: '操作者',
  },
  en: {
    sourceLabel: 'Log source',
    chips: { admin: 'System admin', agency: 'Agencies', training: 'Training centers', employer: 'Employer', case: 'Case activity', online: 'Online members', system: 'System status' },
    adminTitle: 'System administrator activity',
    adminLead: 'Which system administrator did what to employers, workers, agencies, members and cases.',
    adminSearchPlaceholder: 'Person, target or activity',
    agencyTitle: 'Agency activity',
    agencyLead: 'System administrators can review all agencies. Members retain their existing access restrictions.',
    agencySearchPlaceholder: 'Organization, person, target or activity',
    trainingTitle: 'Training center activity',
    trainingLead: 'System administrators can review all training centers. Centers retain their existing access restrictions.',
    trainingSearchPlaceholder: 'Organization, person, target or activity',
    caseTitle: 'Case activity log',
    caseLead: 'Document reviews, progress changes and document access are recorded here.',
    actor: 'by',
  },
};

export default function HrAdminActivityLog({ isAdmin = false, caseRows = [] }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const sources = adminActivitySources(isAdmin);
  const [source, setSource] = useState(sources[0]);
  const [visited, setVisited] = useState(() => new Set([sources[0]]));
  const select = next => {
    setSource(next);
    setVisited(prev => (prev.has(next) ? prev : new Set(prev).add(next)));
  };

  const panel = current => {
    switch (current) {
      case 'admin':
        return <HrActivityLog variant="panel" title={t.adminTitle} lead={t.adminLead} showCount
          endpoint="/api/hr/admin-audit"
          filters={[{ key: 'q', param: 'q', type: 'search', placeholder: t.adminSearchPlaceholder }]}
          normalize={normalizeAdminAuditRow} />;
      case 'agency':
        return <HrActivityLog variant="panel" title={t.agencyTitle} lead={t.agencyLead}
          endpoint="/api/hr/organization-audit" fixedParams={{ kind: 'agency' }}
          filters={[{ key: 'q', param: 'q', type: 'search', placeholder: t.agencySearchPlaceholder }]}
          normalize={(row, language) => normalizeOrganizationAuditRow(row, language, 'agency')} />;
      case 'training':
        return <HrActivityLog variant="panel" title={t.trainingTitle} lead={t.trainingLead}
          endpoint="/api/hr/organization-audit" fixedParams={{ kind: 'training' }}
          filters={[{ key: 'q', param: 'q', type: 'search', placeholder: t.trainingSearchPlaceholder }]}
          normalize={(row, language) => normalizeOrganizationAuditRow(row, language, 'training')} />;
      case 'employer':
        return <HrEmployerActivityLog variant="panel" />;
      case 'online':
        return <HrOnlineMembers />;
      case 'system':
        return <HrSystemStatus />;
      default:
        return <HrActivityLog variant="panel" title={t.caseTitle} lead={t.caseLead} showCount
          staticRows={caseRows} normalize={(row, language) => normalizeCaseActivityRow(row, language, t)} />;
    }
  };

  return <>
    {sources.length > 1 && <div className={styles.sources} role="group" aria-label={t.sourceLabel}>
      {sources.map(item => <button key={item} type="button" aria-pressed={source === item}
        className={`${styles.sourceChip} ${source === item ? styles.sourceChipActive : ''}`}
        onClick={() => select(item)}>{t.chips[item]}</button>)}
    </div>}
    {sources.filter(item => visited.has(item)).map(item =>
      <div key={item} hidden={source !== item}>{panel(item)}</div>)}
  </>;
}

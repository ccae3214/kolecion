// 操作紀錄統一（第二輪第 14 項）：所有來源共用一份清單元件，差別只在「來源設定」。
// 這裡是純函式：管理員頁的來源清單，以及把各 API 的列正規化成同一種形狀
// { id, title, actor, badges: [{ label, tone }], summary, meta, createdAt, changes }。
// 不 import '@/…'，node:test 可以直接測；API 與權限不變，誰看得到哪個來源仍由後端決定。
import { AGENCY_AUDIT_ACTIONS } from './hr-agency-audit-core.js';
import { EMPLOYER_LOG_ACTIONS, EMPLOYER_LOG_ACTOR_ROLES } from './hr-employer-log-core.js';
import { WORKER_LOG_ACTIONS, WORKER_LOG_ACTOR_ROLES } from './hr-worker-log-core.js';
import { TC_AUDIT_ACTION_EN, TC_AUDIT_ACTION_ZH, TC_AUDIT_TYPE_EN, TC_AUDIT_TYPE_ZH, tcAuditSummaryEn } from './hr-tc-audit-shared.js';

// 管理員操作紀錄頁的來源篩選（原四面板：系統管理員／仲介與訓練中心／雇主／案件歷程，
// 機構面板的「仲介／訓練中心」下拉拆成兩個來源 chip，API 與參數不變）。
export const ADMIN_ACTIVITY_SOURCES = ['admin', 'agency', 'training', 'employer', 'case', 'online', 'system'];

// 非管理員（仲介管理者）在管理頁只看得到案件歷程，維持原範圍。
export function adminActivitySources(isAdmin) {
  return isAdmin ? [...ADMIN_ACTIVITY_SOURCES] : ['case'];
}

const badge = (label, tone = 'action') => (label ? [{ label, tone }] : []);
const summaryOf = (row, language) => (language === 'en' ? row.summary_en : '') || row.summary_zh || row.summary || '';

// 仲介機構操作紀錄（/api/hr/agency-audit，機構管理者看自己的、管理員代入查指定機構）。
export function normalizeAgencyAuditRow(row, language, t) {
  const action = AGENCY_AUDIT_ACTIONS[row.action];
  return {
    id: row.id,
    title: row.actor_name || '',
    badges: [
      ...badge(row.actor_is_admin ? t.admin : '', 'admin'),
      ...badge(row.actor_is_system_admin ? t.systemAdmin : '', 'system'),
      ...badge(action?.[language]),
    ],
    summary: summaryOf(row, language),
    createdAt: row.created_at,
    changes: { before: row.before_data, after: row.after_data },
  };
}

// 雇主／工作者操作紀錄（/api/hr/employer-log、/api/hr/worker-log；本人 self 與 staff 共用同一份實作）。
function normalizeMemberLogRow(row, language, t, { self, selfRole, actions, roles, subjectName }) {
  const mine = self && row.actor_role === selfRole;
  const role = roles[row.actor_role] || roles.system;
  return {
    id: row.id,
    title: self ? '' : subjectName || '',
    actor: mine ? t.you : row.actor_name || '',
    badges: [
      ...badge(mine ? t.you : role[language], mine ? 'self' : 'role'),
      ...badge(actions[row.action]?.[language]),
    ],
    summary: summaryOf(row, language),
    createdAt: row.created_at,
  };
}

export const normalizeEmployerLogRow = (row, language, t, { self = false } = {}) =>
  normalizeMemberLogRow(row, language, t, {
    self, selfRole: 'employer', actions: EMPLOYER_LOG_ACTIONS, roles: EMPLOYER_LOG_ACTOR_ROLES, subjectName: row.employer_name,
  });

export const normalizeWorkerLogRow = (row, language, t, { self = false } = {}) =>
  normalizeMemberLogRow(row, language, t, {
    self, selfRole: 'worker', actions: WORKER_LOG_ACTIONS, roles: WORKER_LOG_ACTOR_ROLES, subjectName: row.worker_name,
  });

const TC_GOOD = new Set(['create', 'enroll', 'activate', 'register']);
const TC_WARN = new Set(['delete', 'unenroll', 'deactivate']);

// 訓練中心自己的操作紀錄（/api/hr/training-center/audit）。
export function normalizeTrainingCenterAuditRow(row, language) {
  const en = language === 'en';
  return {
    id: row.id,
    title: (en ? TC_AUDIT_TYPE_EN : TC_AUDIT_TYPE_ZH)[row.target_type] || row.target_type || '—',
    badges: badge((en ? TC_AUDIT_ACTION_EN : TC_AUDIT_ACTION_ZH)[row.action] || row.action,
      TC_GOOD.has(row.action) ? 'self' : TC_WARN.has(row.action) ? 'warn' : 'role'),
    summary: en ? tcAuditSummaryEn(row) : row.summary,
    createdAt: row.created_at,
  };
}

// 管理員頁的機構來源（/api/hr/organization-audit?kind=agency|training，全站唯讀查閱）。
export function normalizeOrganizationAuditRow(row, language, kind) {
  return {
    id: row.id,
    title: row.organization_name || '—',
    actor: row.actor_name || '',
    badges: [],
    summary: language === 'en'
      ? (kind === 'training' ? tcAuditSummaryEn(row) : row.summary_en || row.summary)
      : row.summary,
    createdAt: row.created_at,
  };
}

// 系統管理員操作紀錄（/api/hr/admin-audit）。
export function normalizeAdminAuditRow(row) {
  return {
    id: row.id,
    title: '',
    badges: [],
    summary: row.summary || '',
    meta: [row.action, row.actor_email].filter(Boolean).join(' · '),
    createdAt: row.created_at,
    changes: { before: row.before_data, after: row.after_data, details: row.details_data },
  };
}

// 人力案件操作歷程（管理頁資料的 activity，範圍由後端依角色決定；非管理員沒有 actor_email）。
export function normalizeCaseActivityRow(row, language, t) {
  return {
    id: row.id,
    title: [row.action, row.case_number].filter(Boolean).join(' · '),
    badges: [],
    summary: '',
    meta: [row.detail, row.actor_email ? `${t.actor} ${row.actor_email}` : ''].filter(Boolean).join(' · '),
    createdAt: row.created_at,
  };
}

// 工作者文件下載權限的單一口徑（第四輪第 5 項，個資止血）：
// - 系統管理員、工作者本人、工作者目前所屬菲律賓仲介：隨時可下載（建案前審核文件是正常流程，不擋）。
// - 雇主、案件負責台灣仲介：只限「進行中案件」，結案後保留 90 天寬限期（入境後補件、查核），
//   寬限期過後前雇主／前仲介就不能再下載護照等文件。
// 寬限期起點是 hr_cases.closed_at（結案時寫入、重開清除）；舊資料沒有 closed_at 時退回 updated_at。
import { caseTaiwanAgencyId } from './hr-case-agency.js';

export const DOCUMENT_DOWNLOAD_GRACE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const sameId = (a, b) => a != null && b != null && Number(a) === Number(b);

// 這個案件目前是否開放雇主／台灣仲介下載文件（進行中，或結案未滿寬限期）。
export function caseDocumentAccessOpen(caseRow, now = new Date()) {
  if (!caseRow) return false;
  if (caseRow.status !== 'closed') return true;
  const closedAt = caseRow.closed_at || caseRow.updated_at;
  const closedTime = closedAt ? new Date(closedAt).getTime() : NaN;
  if (!Number.isFinite(closedTime)) return false;
  return now.getTime() - closedTime <= DOCUMENT_DOWNLOAD_GRACE_DAYS * DAY_MS;
}

// worker: { id, agency_id }；cases: 這位工作者的案件 [{ employer_id, employer_agency_id,
// case_taiwan_agency_id, status, closed_at, updated_at }]。
export function canDownloadWorkerDocuments(principal, worker, cases, now = new Date()) {
  if (!principal?.role || !worker) return false;
  if (principal.role === 'admin') return true;
  if (principal.role === 'worker') return sameId(principal.worker_id, worker.id);
  if (principal.role === 'agency' && sameId(principal.agency_id, worker.agency_id)) return true;
  const rows = Array.isArray(cases) ? cases : [];
  if (principal.role === 'employer') {
    return rows.some(item => sameId(item.employer_id, principal.employer_id) && caseDocumentAccessOpen(item, now));
  }
  if (principal.role === 'agency') {
    return rows.some(item => sameId(caseTaiwanAgencyId(item), principal.agency_id) && caseDocumentAccessOpen(item, now));
  }
  return false;
}

// 曾經相關、但案件都已結案且過了寬限期（給錯誤訊息分辨「無權」與「寬限期已過」）。
export function documentAccessExpired(principal, worker, cases, now = new Date()) {
  if (canDownloadWorkerDocuments(principal, worker, cases, now)) return false;
  const rows = Array.isArray(cases) ? cases : [];
  if (principal?.role === 'employer') return rows.some(item => sameId(item.employer_id, principal.employer_id));
  if (principal?.role === 'agency') return rows.some(item => sameId(caseTaiwanAgencyId(item), principal.agency_id));
  return false;
}

export const DOCUMENT_ACCESS_EXPIRED_MESSAGE = '案件已結案且超過 90 天寬限期，無法再下載這位工作者的文件；如仍需文件，請聯絡系統管理員。';

// 工作者首頁的純函式投影（第四輪第 4、9 項）：預計出發日、下一步卡排序、
// 入境後在台期限。不碰資料庫，前後端與 node:test 都能用。
import { workerNeedsUpload } from './hr-worker-stages.js';

const dateOnly = value => {
  const text = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
};

// 預計出發／入境日：機票步驟日期（已訂票的出境日）優先，其次預定入境步驟，
// 最後案件預計開始日（聊天室案件面板看得到、工作者首頁以前看不到的那個）。
// 已實際入境就回 actual，首頁改顯示實際入境日、不再顯示「預計」。
export function departureInfo({ steps = [], caseRow = null } = {}) {
  const stepDate = key => dateOnly(steps.find(step => step.step_key === key)?.completed_on);
  const actualEntry = stepDate('actual_entry');
  if (actualEntry) return { date: actualEntry, source: 'actual_entry', arrived: true };
  const ticket = steps.find(step => step.step_key === 'ticket');
  const ticketDate = dateOnly(ticket?.completed_on) || dateOnly(ticket?.started_on);
  if (ticketDate) return { date: ticketDate, source: 'ticket', detail: String(ticket?.detail || ticket?.note || '').trim(), arrived: false };
  const expectedEntry = stepDate('expected_entry');
  if (expectedEntry) return { date: expectedEntry, source: 'expected_entry', arrived: false };
  const expectedStart = dateOnly(caseRow?.expected_start_date);
  if (expectedStart) return { date: expectedStart, source: 'case_expected_start', arrived: false };
  return { date: '', source: '', arrived: false };
}

// 面試常駐卡要顯示的那一場：優先最近的未來面試（scheduled），
// 沒有未來場次就顯示最近一場已結束的（結果還查得到，不靠通知）。
export function interviewCard(interviews = [], now = new Date()) {
  const rows = (interviews || []).filter(row => row && (row.interview_at || row.status === 'scheduled'));
  if (!rows.length) return null;
  const time = row => {
    const parsed = Date.parse(row.interview_at || '');
    return Number.isNaN(parsed) ? null : parsed;
  };
  const upcoming = rows
    .filter(row => row.status === 'scheduled' && (time(row) === null || time(row) >= now.getTime() - 60 * 60 * 1000))
    .sort((a, b) => (time(a) ?? Infinity) - (time(b) ?? Infinity));
  if (upcoming.length) return { ...upcoming[0], upcoming: true };
  const past = rows.filter(row => time(row) !== null).sort((a, b) => time(b) - time(a));
  return past.length ? { ...past[0], upcoming: false } : null;
}

// 下一步卡依實際卡點排序（第 9 項）：文件退回 ＞ 面試 ＞ 未繳費 ＞ 同意書 ＞
// 學習落後 ＞ 待補文件。只列真的存在的卡點；都沒有回空陣列（畫面顯示通用提示）。
export const WORKER_NEXT_STEP_ORDER = ['returned', 'interview', 'unpaid', 'consent', 'lagging', 'missing'];
export function workerNextSteps({
  requirements = [], interviews = [], unpaidFeeCount = 0, trainingUnpaidCount = 0,
  consentPending = false, lagging = false, now = new Date(),
} = {}) {
  const steps = [];
  const returned = requirements.filter(item => workerNeedsUpload(item) && item.status === 'returned');
  if (returned.length) steps.push({ key: 'returned', count: returned.length, names: returned.map(item => item.name).filter(Boolean) });
  const card = interviewCard(interviews, now);
  if (card?.upcoming) steps.push({ key: 'interview', count: 1, interview: card });
  const unpaid = (Number(unpaidFeeCount) || 0) + (Number(trainingUnpaidCount) || 0);
  if (unpaid > 0) steps.push({ key: 'unpaid', count: unpaid });
  if (consentPending) steps.push({ key: 'consent', count: 1 });
  if (lagging) steps.push({ key: 'lagging', count: 1 });
  const missing = requirements.filter(item => workerNeedsUpload(item) && item.status !== 'returned');
  if (missing.length) steps.push({ key: 'missing', count: missing.length, names: missing.map(item => item.name).filter(Boolean) });
  return steps.sort((a, b) => WORKER_NEXT_STEP_ORDER.indexOf(a.key) - WORKER_NEXT_STEP_ORDER.indexOf(b.key));
}

// 入境後工作者本人要看的在台期限（居留證／健檢／護照）；入國通報、聘僱許可
// 是仲介辦理事項，不放進工作者期限卡（提醒也不發工作者，見 hr-expiry-reminders-store）。
export const WORKER_POST_ARRIVAL_KINDS = ['entry_health', 'arc_apply', 'health_6', 'health_18', 'health_30', 'arc_expiry', 'passport_expiry'];
export function workerPostArrivalDeadlines(reminders = []) {
  return (reminders || [])
    .filter(item => WORKER_POST_ARRIVAL_KINDS.includes(item.kind))
    .slice()
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
}

// 待辦內容（第 4 項）：計數與清單同一口徑——未完成案件待辦逐筆列出，
// 不再只給一個數字、點進去卻找不到是哪幾件。
export function openCaseTasks(tasks = [], caseId = null) {
  return (tasks || [])
    .filter(task => task.status !== 'done' && (caseId === null || Number(task.case_id) === Number(caseId)))
    .slice()
    .sort((a, b) => String(a.due_date || '9999-12-31').localeCompare(String(b.due_date || '9999-12-31')) || Number(a.id) - Number(b.id));
}

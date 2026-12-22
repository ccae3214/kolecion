// 以雇主為單位的案件總覽：把同一個雇主的需求單、來台案件、已錄用人選的訂金放在一起看。
// 純函式（不碰資料庫、不授予權限）；資料範圍由伺服器決定，這裡只整理已經送到畫面上的資料。
import { caseStatus, orderStatus } from '@/lib/hr-agency-stalled';
import { STALL_DAYS } from '@/lib/hr-agency-stalled';
import { isActiveMatchingOrder } from '@/lib/hr-workflow';

const sameId = (a, b) => String(a) === String(b);

export function employerOverview(employer, { orders = [], assignments = [], routes = [], candidates = [], cases = [], steps = [], agencyType, now = Date.now(), minDays = STALL_DAYS } = {}) {
  const ownOrders = orders.filter(order => sameId(order.employer_id, employer.id));
  const orderRows = ownOrders.map(order => {
    const status = orderStatus(order, { assignments, routes, candidates, agencyType, now });
    const flow = status?.flow;
    return { id: order.id, jobType: order.job_type || '', headcount: Number(order.headcount) || 0, status: order.status, active: isActiveMatchingOrder(order, assignments, routes, candidates), hired: flow ? flow.hired : 0, step: flow ? flow.step : null,
      stateId: status?.stateId || null, days: status?.days ?? null, stalled: status?.days != null && status.days >= minDays };
  });
  const caseRows = cases.filter(item => sameId(item.employer_id, employer.id)).map(item => {
    const status = caseStatus(item, steps, { agencyType, now });
    const own = steps.filter(step => sameId(step.case_id, item.id));
    return { id: item.id, caseNumber: item.case_number || '', workerName: item.worker_name || '', status: item.status, stateId: status?.stateId || null, days: status?.days ?? null,
      stalled: status?.days != null && status.days >= minDays, done: own.filter(step => step.completed_on).length, total: own.length };
  });
  const orderIds = new Set(ownOrders.map(order => String(order.id)));
  // 訂金金額只有台灣仲介收得到（伺服器對其他人會移除欄位），沒有欄位就不顯示訂金區塊。
  const deposits = candidates.filter(row => row.status === 'passed' && orderIds.has(String(row.job_order_id)) && 'deposit_amount' in row)
    .map(row => ({ orderId: row.job_order_id, workerName: row.worker_name || '', amount: row.deposit_amount === null || row.deposit_amount === undefined || row.deposit_amount === '' ? null : Number(row.deposit_amount) }));
  const stalledCount = orderRows.filter(row => row.stalled).length + caseRows.filter(row => row.stalled).length;
  return { orders: orderRows, cases: caseRows, deposits, openOrders: orderRows.filter(row => row.active).length, openCases: caseRows.filter(row => row.status === 'open').length, stalledCount };
}
export function overviewList(employers = [], context = {}) {
  return employers.map(employer => ({ employer, overview: employerOverview(employer, context) }))
    .sort((a, b) => b.overview.stalledCount - a.overview.stalledCount || (b.overview.openOrders + b.overview.openCases) - (a.overview.openOrders + a.overview.openCases) || String(a.employer.name || '').localeCompare(String(b.employer.name || ''), 'zh-Hant'));
}

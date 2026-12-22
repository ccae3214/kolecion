// 「卡關案件」：需求單或來台案件超過幾天沒有任何進度，列出來提醒仲介去追。
// 純函式（不碰資料庫、不改資料），只回傳代碼；畫面依語言轉成中文或英文。
import { orderJourney, isActiveMatchingOrder } from '@/lib/hr-workflow';
import { caseNextSteps, orderNextSteps } from '@/lib/hr-agency-next-steps';

export const STALL_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;
const sameId = (a, b) => String(a) === String(b);
const stamp = value => { const time = value ? new Date(value).getTime() : NaN; return Number.isFinite(time) ? time : 0; };
const latest = (...values) => Math.max(0, ...values.map(stamp));
export const idleDays = (last, now) => last > 0 ? Math.max(0, Math.floor((now - last) / DAY)) : null;

// 需求單最後一次有動靜：需求本身、分派給仲介、轉給菲律賓仲介、人選狀態變更，取最晚的。
export function lastOrderActivity(order, assignments = [], routes = [], candidates = []) {
  const dispatches = assignments.filter(row => sameId(row.job_order_id, order.id));
  const forwarded = routes.filter(row => dispatches.some(item => sameId(item.id, row.order_agency_id)));
  const people = candidates.filter(row => sameId(row.job_order_id, order.id) || forwarded.some(item => sameId(item.id, row.route_id)));
  return latest(order.updated_at, order.created_at, ...dispatches.map(row => row.created_at), ...forwarded.map(row => row.created_at), ...people.map(row => row.updated_at || row.created_at));
}
export function lastCaseActivity(caseItem, steps = []) {
  return latest(caseItem.updated_at, caseItem.created_at, ...steps.map(step => step.updated_at), ...steps.map(step => step.completed_on));
}

// 單一需求單或案件目前的「下一步」與停留天數；已完成、已取消、暫停中的回傳 null。
export function orderStatus(order, { assignments = [], routes = [], candidates = [], agencyType, now = Date.now() }) {
  if (!order || !isActiveMatchingOrder(order, assignments, routes, candidates)) return null;
  const flow = orderJourney(order, assignments, routes, candidates);
  const guide = orderNextSteps(order, flow, agencyType);
  if (!guide || !guide.actions.length) return null;
  return { stateId: guide.id, actions: guide.actions, days: idleDays(lastOrderActivity(order, assignments, routes, candidates), now), flow };
}
export function caseStatus(caseItem, steps = [], { agencyType, now = Date.now() }) {
  if (!caseItem || caseItem.status !== 'open') return null;
  const own = steps.filter(step => sameId(step.case_id, caseItem.id));
  const guide = caseNextSteps(own, agencyType);
  if (!guide || !guide.actions.length) return null;
  return { stateId: guide.id, actions: guide.actions, days: idleDays(lastCaseActivity(caseItem, own), now), steps: own };
}

export function stalledItems({ orders = [], assignments = [], routes = [], candidates = [], cases = [], steps = [], agencyType, now = Date.now(), minDays = STALL_DAYS } = {}) {
  const items = [];
  for (const order of orders) {
    const status = orderStatus(order, { assignments, routes, candidates, agencyType, now });
    if (status && status.days !== null && status.days >= minDays) items.push({ kind: 'order', id: order.id, title: order.employer_name || '', detail: order.job_type || '', stateId: status.stateId, actions: status.actions, days: status.days });
  }
  for (const caseItem of cases) {
    const status = caseStatus(caseItem, steps, { agencyType, now });
    if (status && status.days !== null && status.days >= minDays) items.push({ kind: 'case', id: caseItem.id, title: [caseItem.worker_name, caseItem.employer_name].filter(Boolean).join(' · ') || caseItem.case_number || '', detail: caseItem.case_number || '', stateId: status.stateId, actions: status.actions, days: status.days });
  }
  return items.sort((a, b) => b.days - a.days || String(a.kind).localeCompare(String(b.kind)) || Number(a.id) - Number(b.id));
}

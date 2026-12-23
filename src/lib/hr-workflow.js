// Presentation-only projections. These helpers do not grant permissions or mutate records.
import { workerNeedsUpload } from './hr-worker-stages.js';
import { caseTaiwanAgencyId } from './hr-case-agency.js';
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
export function membershipState(data = {}) {
  if (data.role && data.role !== 'pending') return 'ready';
  return ['worker', 'employer', 'agency', 'training_center'].includes(data.requestedRole) ? 'waiting' : 'choose';
}
// 需求建立後雇主就能直接挑選（台灣仲介由雇主所屬機構決定，不再有「仲介分工」這一步）。
export const MATCH_STEPS = ['需求建立', '挑選／指定人選', '面試確認', '錄用辦件'];
export function orderJourney(order, assignments = [], routes = [], candidates = []) {
  const dispatches = assignments.filter(row => sameId(row.job_order_id, order.id));
  const forwarded = routes.filter(row => dispatches.some(item => sameId(item.id, row.order_agency_id)));
  const people = candidates.filter(row => sameId(row.job_order_id, order.id) || forwarded.some(item => sameId(item.id, row.route_id)));
  const hired = people.filter(row => row.status === 'passed').length;
  const actionable = order.status === 'open' && hired < Number(order.headcount);
  const step = order.status === 'filled' ? 3 : people.some(row => row.status === 'scheduled' || row.status === 'passed') ? 2 : people.some(row => row.status !== 'rejected') || forwarded.length ? 1 : 0;
  const next = order.status === 'cancelled' ? '需求已取消，保留歷史供查閱。'
    : !actionable ? '已完成錄用，請到來台程序追蹤後續辦件。'
    : step >= 2 ? '雇主確認面試結果；錄用後會建立正式案件。'
    : people.some(row => row.status === 'proposed') ? '等待雇主安排面試或確認人選。'
    // 已派送但還沒有人選：雇主可以自己挑，也可以等菲律賓仲介指定，兩種都要講清楚，避免雇主以為只能等。
    : forwarded.length ? '尚無人選：雇主可按「挑選人選」自行挑選，或等待菲律賓仲介指定。'
    : '雇主可從所屬台灣仲介已認證的菲律賓仲介中，挑選符合工作類型的工作者。';
  return { step, actionable, hired, dispatches, routes: forwarded, candidates: people, next };
}
// 需求單標題：雇主姓名；已有錄用工作者（status === 'passed'）時接上工作者姓名，多人以「、」分隔。
export function orderTitle(order, candidates = []) {
  const employer = String(order?.employer_name || '').trim();
  const hired = candidates
    .filter(row => sameId(row.job_order_id, order?.id) && row.status === 'passed' && row.worker_name)
    .map(row => String(row.worker_name).trim());
  const workers = [...new Set(hired)].join('、');
  return [employer, workers].filter(Boolean).join(' · ') || `需求單 #${order?.id}`;
}
// 需求單是否還在配對中（需求與配對列表預設只列這些）：已取消、已額滿、
// 或錄用人數已達需求人數的單配對已完成，不再出現在列表；部分錄用但還差
// 名額的仍在配對中，保留。案件本身不受影響，仍在案件／進度裡追蹤。
export function isActiveMatchingOrder(order, assignments = [], routes = [], candidates = []) {
  if (!order || order.status === 'cancelled' || order.status === 'filled') return false;
  return orderJourney(order, assignments, routes, candidates).hired < Number(order.headcount || 1);
}
// 雇主「需求與配對」需求單列表的進度篩選。預設「進行中」（還在配對中的單，
// 不含已取消與已錄用額滿）；選項另有四個進度（MATCH_STEPS）、「已取消」
// 與「全部」，選到時仍可查已取消／已錄用的單。
export const ORDER_PROGRESS_FILTERS = [
  ['active', '進行中'],
  ['created', MATCH_STEPS[0]],
  ['candidates', MATCH_STEPS[1]],
  ['interview', MATCH_STEPS[2]],
  ['hired', MATCH_STEPS[3]],
  ['cancelled', '已取消'],
  ['all', '全部'],
];
const PROGRESS_KEY_BY_STEP = ['created', 'candidates', 'interview', 'hired'];
// 需求單目前所在的進度分組；已取消的單獨一組，不看人選狀態。
export function orderProgressGroup(order, assignments = [], routes = [], candidates = []) {
  if (order.status === 'cancelled') return 'cancelled';
  return PROGRESS_KEY_BY_STEP[orderJourney(order, assignments, routes, candidates).step] || 'created';
}
export function orderProgressCounts(orders = [], assignments = [], routes = [], candidates = []) {
  const counts = { all: orders.length, active: 0, created: 0, candidates: 0, interview: 0, hired: 0, cancelled: 0 };
  for (const order of orders) {
    counts[orderProgressGroup(order, assignments, routes, candidates)] += 1;
    if (isActiveMatchingOrder(order, assignments, routes, candidates)) counts.active += 1;
  }
  return counts;
}
export function filterOrdersByProgress(orders = [], filter = 'active', assignments = [], routes = [], candidates = []) {
  if (filter === 'all') return orders;
  if (filter === 'active') return orders.filter(order => isActiveMatchingOrder(order, assignments, routes, candidates));
  return orders.filter(order => orderProgressGroup(order, assignments, routes, candidates) === filter);
}
// 雇主挑選人選的規則：
// - 需求 1 人：只能在「面試確認」之前挑選，已有人選安排面試或錄用（進度 2 以後）就不能再挑。
// - 需求 2 人以上：只要還沒額滿就能繼續挑選；其中幾位已安排面試或錄用，不影響挑選其餘名額。
// 額滿或取消的需求單一律不能再挑。伺服器（_post/job-orders.js）用同一套規則把關。
export const ORDER_PICK_CLOSED_MESSAGE = '此需求單已進入面試或錄用階段，無法再挑選工作者。';
export function orderAllowsPicking(order, assignments = [], routes = [], candidates = []) {
  const flow = orderJourney(order, assignments, routes, candidates);
  return flow.actionable && (flow.step < 2 || Number(order?.headcount) > 1);
}
export function agencySnapshot(agency, data) {
  const members = (data.members || []).filter(row => sameId(row.agency_id, agency.id));
  const employers = (data.employers || []).filter(row => sameId(row.agency_id, agency.id));
  const workers = (data.workers || []).filter(row => sameId(row.agency_id, agency.id));
  const dispatches = (data.orderAgencies || []).filter(row => sameId(row.taiwan_agency_id, agency.id));
  const routes = (data.orderRoutes || []).filter(row => sameId(row.philippines_agency_id, agency.id) || dispatches.some(item => sameId(item.id, row.order_agency_id)));
  const orders = (data.jobOrders || []).filter(row => dispatches.some(item => sameId(item.job_order_id, row.id)) || routes.some(item => sameId(item.job_order_id, row.id)));
  const cases = (data.cases || []).filter(row => sameId(caseTaiwanAgencyId(row), agency.id) || sameId(row.worker_agency_id, agency.id) || workers.some(item => sameId(item.id, row.worker_id)) || (data.orderCandidates || []).some(item => sameId(item.case_id, row.id) && routes.some(route => sameId(route.id, item.route_id))));
  return { members, employers, workers, orders, cases, unassigned: dispatches.filter(row => !row.broker_member_id && orders.some(order => sameId(order.id, row.job_order_id) && isActiveMatchingOrder(order, data.orderAgencies, data.orderRoutes, data.orderCandidates))).length };
}
export function workspaceTasks(data) {
  const openOrders = (data.jobOrders || []).filter(order => orderJourney(order, data.orderAgencies, data.orderRoutes, data.orderCandidates).actionable);
  if (data.role === 'employer') return { title: '今天要推', hint: '先建立需求，再由合作仲介指定人選；錄用後進入辦件。', action: '查看我的需求', tab: 'matching', count: openOrders.length };
  if (data.role === 'agency') {
    // 「下一步」先放真正待辦（待審文件 → 已排的面試 → 需求分工），機構資料缺漏改成卡片上的附註，不再蓋過新的工作。
    const gaps = Array.isArray(data.agencyProfileGaps) ? data.agencyProfileGaps : [];
    const gapNotice = gaps.length ? { text: `另有 ${gaps.length} 項機構資料待補`, action: '前往機構資料', tab: 'basic' } : null;
    const withNotice = task => (gapNotice && task.tab !== 'basic' ? { ...task, notice: gapNotice } : task);
    const newWorkers = data.agencyType === 'philippines' ? Number(data.pendingWorkerRequests) || 0 : 0;
    if (newWorkers > 0) return withNotice({ title: '審核新進工作者', hint: '有人註冊時選了你的機構，核准後對方才會成為你的工作者並開始填履歷；不認識的人可以退回。', action: '前往工作者', tab: 'agencyEmployer', count: newWorkers, countLabel: '位新進工作者待審核' });
    const pendingReview = (data.requirements || []).filter(item => item.status === 'submitted').length;
    if (pendingReview) return withNotice({ title: '審核工作者送來的文件', hint: '工作者已上傳文件，核准或退回並寫明原因，工作者才能接著準備。', action: '前往文件', tab: 'documents', count: pendingReview, countLabel: '份待審文件' });
    const scheduled = (data.orderCandidates || []).filter(item => item.status === 'scheduled' && openOrders.some(order => sameId(order.id, item.job_order_id))).length;
    if (scheduled) return withNotice({ title: '確認已排定的面試', hint: data.agencyType === 'taiwan' ? '向雇主確認面試時間與方式，面試後收回錄用結果，並通知菲律賓仲介。' : '提醒工作者面試時間，準備好履歷與證件，面試後等雇主的錄用結果。', action: '查看需求與配對', tab: 'matching', count: scheduled, countLabel: '場面試' });
    if (data.agencyType === 'taiwan') {
      const myDispatches = (data.orderAgencies || []).filter(row => sameId(row.taiwan_agency_id, data.agencyId));
      const unassigned = myDispatches.filter(row => !row.broker_member_id && openOrders.some(order => sameId(order.id, row.job_order_id))).length;
      if (unassigned) return withNotice({ title: '指派負責業務', hint: '新的需求單還沒有負責業務，指派後雇主與菲律賓仲介才知道要聯絡誰。', action: '查看需求與配對', tab: 'matching', count: unassigned, countLabel: '張需求待指派' });
    } else {
      const ownWorkers = (data.workers || []).filter(worker => sameId(worker.agency_id, data.agencyId));
      const myRoutes = (data.orderRoutes || []).filter(row => sameId(row.philippines_agency_id, data.agencyId));
      const waiting = myRoutes.filter(route => openOrders.some(order => sameId(order.id, route.job_order_id)) && !(data.orderCandidates || []).some(item => sameId(item.route_id, route.id) && item.status !== 'rejected')).length;
      if (waiting && ownWorkers.length) return withNotice({ title: '指定工作者給雇主', hint: '收到的需求還沒有指定人選，挑選符合工作類型的工作者指定給雇主面試。', action: '查看需求與配對', tab: 'matching', count: waiting, countLabel: '張需求待指定' });
      if (!ownWorkers.length && !gaps.length) return { title: '新增你負責的工作者', hint: '先建立工作者與履歷，收到台灣仲介的需求時才能指定人選。', action: '前往工作者', tab: 'agencyEmployer', count: 0, countLabel: '位工作者' };
    }
    if (gaps.length) return { title: '先補齊仲介機構資料', hint: '填寫聯絡人、電話並上傳仲介證書，合作仲介與管理者才能確認你的機構，也才能辦理相互認證。', action: '前往機構資料', tab: 'basic', count: gaps.length, countLabel: '項資料待補' };
    return { title: '今天要推', hint: data.agencyType === 'taiwan' ? '確認負責業務，追蹤雇主選工、錄用與來台進度。' : '查看收到的需求、指定合適的工作者，再處理文件審核與申辦進度。', action: '查看需求與配對', tab: 'matching', count: openOrders.length };
  }
  return { title: '今天要推', hint: '先完善本人履歷，再查看必要文件與來台程序；送審不等於已核准。', action: '查看必要文件', tab: 'documents', count: (data.requirements || []).filter(workerNeedsUpload).length };
}

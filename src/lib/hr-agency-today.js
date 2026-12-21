// 仲介「今天要處理」清單（UI 改版第 7 項）：把原本工作起點疊著的三張卡
// （卡關案件、角色工作摘要、下一步）合成一張清單卡的資料。
// 純函式、只讀現有 props（/api/hr 已回傳的欄位），不新增後端、不改權限。
// 每列帶 tab，畫面點了沿用原卡的跳轉；統計數字只回傳給標題旁小字。
import { stalledItems } from './hr-agency-stalled.js';
import { workspaceTasks } from './hr-workflow.js';
import { workerNeedsUpload } from './hr-worker-stages.js';

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// 依工作者分組文件列（缺件／待審各一組），名稱優先用工作者名單，退回案件上的名字。
function documentRows(data, predicate, kind, rank) {
  const groups = new Map();
  for (const item of data.requirements || []) {
    if (!predicate(item)) continue;
    const key = String(item.worker_id ?? item.case_id ?? item.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()].map(([key, docs]) => {
    const worker = (data.workers || []).find(row => sameId(row.id, docs[0].worker_id));
    const caseItem = (data.cases || []).find(row => sameId(row.id, docs[0].case_id));
    return {
      key: `${kind}:${key}`,
      kind,
      rank,
      tab: 'documents',
      workerName: worker?.name || caseItem?.worker_name || '',
      count: docs.length,
      docNames: docs.map(doc => doc.name).filter(Boolean),
    };
  }).sort((a, b) => b.count - a.count || a.workerName.localeCompare(b.workerName, 'zh-Hant'));
}

export function agencyTodayList(data = {}) {
  const agencyType = data.role === 'agency' ? data.agencyType : null;
  const stats = {
    cases: (data.cases || []).length,
    openOrders: (data.jobOrders || []).filter(order => order.status === 'open').length,
    interviews: (data.orderCandidates || []).filter(candidate => candidate.status === 'scheduled'
      && (data.jobOrders || []).some(order => sameId(order.id, candidate.job_order_id) && order.status === 'open')).length,
    openTasks: (data.tasks || []).filter(task => task.status !== 'done').length,
  };
  if (!agencyType) return { items: [], stats };

  const missing = documentRows(data, workerNeedsUpload, 'missing', 3);
  const review = documentRows(data, item => item.status === 'submitted', 'review', 3);

  // 「下一步」列：workspaceTasks 算出的優先待辦。通用開場（台灣／菲律賓仲介工作起點）
  // 不是待辦，不列；待審文件已逐列列出時也不重複列同一件事。
  const task = workspaceTasks(data);
  const genericStart = /仲介工作起點$/.test(task.title || '');
  const duplicatedReview = review.length > 0 && task.tab === 'documents';
  const next = !genericStart && !duplicatedReview
    ? [{ key: 'next', kind: 'next', rank: 0, tab: task.tab, title: task.title, hint: task.hint, count: task.count, countLabel: task.countLabel || '', action: task.action }]
    : [];
  // 機構資料待補原本是下一步卡的附註，改成清單裡的一列（下一步本身就是補資料時不重複）。
  const gaps = Array.isArray(data.agencyProfileGaps) ? data.agencyProfileGaps : [];
  const gapRow = gaps.length && task.tab !== 'basic'
    ? [{ key: 'profile-gaps', kind: 'missing', rank: 3, tab: 'basic', workerName: '', count: gaps.length, docNames: [], profileGaps: true }]
    : [];

  const stalled = stalledItems({
    orders: data.jobOrders || [], assignments: data.orderAgencies || [], routes: data.orderRoutes || [],
    candidates: data.orderCandidates || [], cases: data.cases || [], steps: data.applicationSteps || [], agencyType,
  }).map(item => ({
    key: `stalled:${item.kind}:${item.id}`, kind: 'stalled', rank: 2,
    tab: item.kind === 'order' ? 'matching' : 'process',
    stalledKind: item.kind, id: item.id, title: item.title, detail: item.detail,
    stateId: item.stateId, days: item.days,
    contacts: [...new Set(item.actions.flatMap(action => action.with))],
  }));

  // 到期事項沿用 /api/hr 已回傳的 expiryReminders（體檢／核准函），逾期排在停滯之前。
  const expiry = (data.expiryReminders || []).map(item => ({
    key: `expiry:${item.kind}:${item.workerId}`, kind: 'expiry', rank: item.overdue ? 1 : 4,
    tab: 'process', expiryKind: item.kind, workerName: item.workerName || '',
    dueOn: item.dueOn, daysLeft: item.daysLeft, overdue: Boolean(item.overdue),
  })).sort((a, b) => a.daysLeft - b.daysLeft);

  const items = [...next, ...expiry.filter(row => row.overdue), ...stalled, ...missing, ...review, ...gapRow, ...expiry.filter(row => !row.overdue)];
  return { items, stats };
}

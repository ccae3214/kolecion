// 仲介「今天要處理」清單（UI 改版第 7 項）：把原本疊著的三張卡
// （卡關案件、角色工作摘要、下一步）合成一張清單卡的資料。
// 純函式、只讀現有 props（/api/hr 已回傳的欄位），不新增後端、不改權限。
// 每列帶 tab＋target 定位（UI 第二輪第 6 項）：點列不只跳分頁，還帶工作者／案件／
// 需求單與文件篩選，落點直接展開該對象。統計數字只回傳給標題旁小字。
import { stalledItems } from './hr-agency-stalled.js';
import { workspaceTasks, isActiveMatchingOrder } from './hr-workflow.js';
import { workerNeedsUpload } from './hr-worker-stages.js';
import { sortChatRooms } from './hr-chat-ui.js';
import { deadlineChain } from './hr-tc-deadline-chain.js';
import { taipeiToday } from './hr-training-auto-status.js';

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
      // 缺件可能是待上傳或被退回混合，篩選退回 'all' 只定位工作者；待審直接套待審核。
      target: {
        workerId: docs[0].worker_id ?? worker?.id ?? null,
        caseId: docs[0].case_id ?? null,
        docFilter: kind === 'review' ? 'submitted'
          : docs.every(doc => doc.status === 'returned') ? 'returned'
          : docs.every(doc => doc.status === 'missing') ? 'missing' : 'all',
      },
    };
  }).sort((a, b) => b.count - a.count || a.workerName.localeCompare(b.workerName, 'zh-Hant'));
}

// 去重（第三輪第 14 項，比照管理員佇列 PR #291）：同一工作者／案件的缺件、
// 待審、到期、停滯併成一列，每個問題保留在 issues 裡當標籤，畫面逐一給直接
// 處理的動作（tab＋target 不變）。列的順序與主動作取優先序最高的第一個問題；
// 列數（items.length、「顯示全部 N 件」）就是去重後的列數，計數口徑一致。
// 下一步、聊天未讀、機構資料待補、停滯需求單不是工作者／案件問題，各自一列。
function mergeTodayRows(items, data) {
  const caseById = new Map((data.cases || []).map(item => [String(item.id), item]));
  const rows = [];
  const rowByKey = new Map();
  for (const item of items) {
    const caseId = item.target?.caseId ?? (item.kind === 'stalled' && item.stalledKind === 'case' ? item.id : null);
    const caseItem = caseId != null ? caseById.get(String(caseId)) : null;
    const workerId = item.target?.workerId ?? caseItem?.worker_id ?? null;
    const mergeable = ['missing', 'review', 'expiry', 'stalled', 'deadline-chain'].includes(item.kind)
      && !item.profileGaps && (workerId != null || caseId != null);
    const key = mergeable ? (workerId != null ? `worker:${workerId}` : `case:${caseId}`) : item.key;
    let row = rowByKey.get(key);
    if (!row) {
      row = {
        ...item,
        key,
        caseId: caseId ?? null,
        workerId: workerId ?? null,
        workerName: item.workerName || caseItem?.worker_name || '',
        caseNumber: caseItem?.case_number || '',
        issues: [],
        kinds: [],
      };
      rowByKey.set(key, row);
      rows.push(row);
    }
    if (!row.workerName && item.workerName) row.workerName = item.workerName;
    if (!row.caseNumber && caseItem?.case_number) row.caseNumber = caseItem.case_number;
    row.issues.push(item);
    if (!row.kinds.includes(item.kind)) row.kinds.push(item.kind);
  }
  return rows;
}

// chatRooms：/api/hr/chat 的房間清單（成員端由 HrAgencyToday 自己抓，管理員代入版不傳，
// 聊天在管理頁處理）。未讀房間一間一列，點了開該房（第三輪第 4 項）。
// 期限全鏈風險列（第二輪第 16 項）：用 /api/hr 已回傳的 trainingEnrollments
// （結訓／考證／取證）、applicationSteps（PDOS／OEC／機票／預定／實際入境）、
// cases 與需求單期限逐案推算；只列來不及（late）與緩衝緊繃（tight），
// 缺日期無法判定（unknown）在訓練中心今天頁顯示、不在仲介今天頁洗版。
export function deadlineChainRows(data = {}, today = taipeiToday()) {
  const stepOf = (caseId, key) => (data.applicationSteps || [])
    .find(step => sameId(step.case_id, caseId) && step.step_key === key)?.completed_on || '';
  const orderOf = caseId => {
    const candidate = (data.orderCandidates || []).find(item => sameId(item.case_id, caseId));
    return candidate ? (data.jobOrders || []).find(order => sameId(order.id, candidate.job_order_id)) : null;
  };
  const rows = [];
  for (const caseItem of data.cases || []) {
    if (caseItem.status === 'closed') continue;
    const enrollment = (data.trainingEnrollments || [])
      .filter(item => sameId(item.worker_id, caseItem.worker_id))
      .sort((a, b) => String(b.training_end_date || '').localeCompare(String(a.training_end_date || '')))[0];
    if (!enrollment) continue;
    const order = orderOf(caseItem.id);
    const chain = deadlineChain({
      today,
      trainingEndDate: enrollment.training_end_date,
      examDate: enrollment.exam_date,
      certPlannedDate: enrollment.certificate_issue_source === 'planned' ? enrollment.certificate_issue_date : '',
      certIssuedDate: enrollment.certificate_issue_source === 'personal_records' ? enrollment.certificate_issue_date : '',
      certified: enrollment.certification_record_status === 'obtained',
      pdosDate: stepOf(caseItem.id, 'pdos'),
      oecDate: stepOf(caseItem.id, 'oec'),
      ticketDate: stepOf(caseItem.id, 'ticket'),
      expectedEntryDate: stepOf(caseItem.id, 'expected_entry'),
      actualEntryDate: stepOf(caseItem.id, 'actual_entry'),
      caseExpectedStartDate: caseItem.expected_start_date,
      orderExpectedStartDate: order?.expected_start_date,
      orderIssueDate: order?.issue_date,
    });
    if (!['late', 'tight'].includes(chain.status)) continue;
    rows.push({
      key: `deadline-chain:${caseItem.id}`, kind: 'deadline-chain',
      rank: chain.status === 'late' ? 1 : 4, tab: 'process',
      workerName: caseItem.worker_name || '', className: enrollment.class_name || '',
      chainStatus: chain.status, minBufferDays: chain.minBufferDays,
      bottleneckKey: chain.bottleneckKey, anchor: chain.anchor,
      target: { workerId: caseItem.worker_id ?? null, caseId: caseItem.id },
    });
  }
  return rows.sort((a, b) => (a.minBufferDays ?? 0) - (b.minBufferDays ?? 0));
}

export function agencyTodayList(data = {}, chatRooms = []) {
  const agencyType = data.role === 'agency' ? data.agencyType : null;
  const stats = {
    cases: (data.cases || []).length,
    openOrders: (data.jobOrders || []).filter(order => isActiveMatchingOrder(order, data.orderAgencies, data.orderRoutes, data.orderCandidates)).length,
    interviews: (data.orderCandidates || []).filter(candidate => candidate.status === 'scheduled'
      && (data.jobOrders || []).some(order => sameId(order.id, candidate.job_order_id) && isActiveMatchingOrder(order, data.orderAgencies, data.orderRoutes, data.orderCandidates))).length,
    openTasks: (data.tasks || []).filter(task => task.status !== 'done').length,
  };
  if (!agencyType) return { items: [], stats };

  const missing = documentRows(data, workerNeedsUpload, 'missing', 3);
  const review = documentRows(data, item => item.status === 'submitted', 'review', 3);

  // 「下一步」列：workspaceTasks 算出的優先待辦。通用開場（今天要推）
  // 不是待辦，不列；待審文件已逐列列出時也不重複列同一件事。
  const task = workspaceTasks(data);
  const genericStart = task.title === '今天要推';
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
    target: item.kind === 'order' ? { orderId: item.id } : { caseId: item.id },
    stateId: item.stateId, days: item.days,
    contacts: [...new Set(item.actions.flatMap(action => action.with))],
  }));

  // 到期事項沿用 /api/hr 已回傳的 expiryReminders（體檢／核准函），逾期排在停滯之前。
  const expiry = (data.expiryReminders || []).map(item => ({
    key: `expiry:${item.kind}:${item.workerId}`, kind: 'expiry', rank: item.overdue ? 1 : 4,
    tab: 'process', expiryKind: item.kind, workerName: item.workerName || '',
    target: { workerId: item.workerId ?? null, caseId: (data.cases || []).find(row => sameId(row.worker_id, item.workerId))?.id ?? null },
    dueOn: item.dueOn, daysLeft: item.daysLeft, overdue: Boolean(item.overdue),
  })).sort((a, b) => a.daysLeft - b.daysLeft);

  const chat = sortChatRooms((chatRooms || []).filter(room => Number(room.unreadCount) > 0)).map(room => ({
    key: `chat:${room.id}`, kind: 'chat', rank: 1, tab: 'chat',
    roomId: room.id, title: room.title || '', unreadCount: Number(room.unreadCount) || 0,
    lastMessage: room.lastMessage || '', target: { roomId: room.id },
  }));

  const chains = deadlineChainRows(data);
  const items = mergeTodayRows(
    [...next, ...chat, ...chains.filter(row => row.chainStatus === 'late'),
      ...expiry.filter(row => row.overdue), ...stalled, ...missing, ...review, ...gapRow,
      ...expiry.filter(row => !row.overdue), ...chains.filter(row => row.chainStatus !== 'late')],
    data,
  );
  return { items, stats };
}

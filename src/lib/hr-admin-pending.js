// 管理員「待處理」例外佇列（UI 改版第 9 項、第二輪第 3／7／8 項）：首頁只剩
// 需要人處理的例外，一列一個對象（同一案件的多個問題併列標籤）、點了直接處理。
// 純函式、只讀 /api/hr 已回傳的欄位（聊天未讀由元件另外讀 /api/hr/chat 後傳入，
// 與聊天徽章／提醒同一支 API），不新增後端。統計數字不進佇列，由畫面降為小字
// 顯示，且每個數字都標單位（列／件／份），與實際列數一致。
// 管理員「待處理」例外佇列（UI 改版第 9 項）：首頁只剩需要人處理的例外，
// 一列一事、點了直接處理。純函式、只讀 /api/hr 已回傳的欄位（聊天未讀由
// 元件另外讀 /api/hr/chat 後傳入，與聊天徽章／提醒同一支 API），不新增後端。
// 統計數字不進佇列，由畫面降為小字顯示。
// 每組帶 viewAll 定位（UI 第二輪第 6 項）：「查看全部」帶著該組的篩選條件落點，
// 不再只是跳到未篩選的清單。target 由畫面映射到既有跳轉（open／openDocuments）。

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const dateText = value => String(value || '').slice(0, 10);
const daysBetween = (from, to) => Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

// 舊分頁值 → 新導航（9→6）映射，sessionStorage hr-admin-active 舊值與既有
// setActive 跳轉（提醒、會員申請、仲介目錄）都走這裡集中相容：documents 併入
// 待處理的文件審核子檢視，舊總覽 overview 已退役、映射到待處理佇列（第二輪
// 第 8 項，行事曆／最近更新併入佇列頁尾），三個工作區併入工作區子分頁，
// 名冊四舊值與 workflow／tasks 沿用改版 5-6 的映射。未知值回 null。
const ROSTER_VIEWS = ['employers', 'workers', 'agencies', 'members'];
const WORKSPACE_VIEWS = ['taiwanAgencyWorkspace', 'philippinesAgencyWorkspace', 'training'];
export function resolveAdminNav(value) {
  if (ROSTER_VIEWS.includes(value)) return { active: 'roster', rosterView: value };
  if (value === 'workflow' || value === 'tasks') return { active: 'cases', caseView: value };
  if (value === 'overview') return { active: 'pending', pendingView: 'queue' };
  if (value === 'documents') return { active: 'pending', pendingView: 'documents' };
  if (value === 'pending') return { active: 'pending', pendingView: 'queue' };
  if (WORKSPACE_VIEWS.includes(value)) return { active: 'workspaces', workspaceView: value };
  if (['cases', 'chat', 'roster', 'workspaces', 'activity'].includes(value)) return { active: value };
  return null;
}

// 例外佇列分組（順序即畫面順序）：待審核會員申請、待審文件、逾期與受阻、
// 未指派案件、缺件待補、聊天未讀。沒有例外的分組不回傳，畫面只剩要處理的事。
export function collectAdminExceptions(data = {}, { today, chatRooms = [] } = {}) {
  const todayText = today || new Date().toLocaleDateString('en-CA');
  const cases = data.cases || [];
  const requirements = data.requirements || [];
  const groups = [];

  // 待審核會員申請：尚未指派會員類型且啟用中（與會員申請通知的判斷相同）。
  const memberRequests = (data.members || [])
    .filter(member => !member.role && member.active)
    .map(member => ({
      key: `member:${member.id}`,
      kind: 'member',
      memberId: member.id,
      name: member.display_name || '',
      requestedRole: member.requested_role || '',
      agencyName: member.requested_agency_name || '',
    }));
  if (memberRequests.length) groups.push({ key: 'memberRequests', label: '待審核會員申請', items: memberRequests, viewAll: { target: 'members', filter: 'pendingMembers' } });

  // 待審文件：已送出待審核的文件依工作者分組（同原待審文件鈴鐺的分組方式）。
  const documentGroups = new Map();
  for (const row of requirements.filter(item => item.status === 'submitted')) {
    const key = String(row.worker_id ?? row.id);
    if (!documentGroups.has(key)) documentGroups.set(key, []);
    documentGroups.get(key).push(row);
  }
  const pendingDocuments = [...documentGroups.values()].map(docs => ({
    key: `documents:${docs[0].worker_id}`,
    kind: 'documents',
    workerId: docs[0].worker_id,
    workerName: docs[0].worker_name || '',
    count: docs.length,
    docNames: docs.map(doc => doc.name).filter(Boolean),
  })).sort((a, b) => b.count - a.count || a.workerName.localeCompare(b.workerName, 'zh-Hant'));
  if (pendingDocuments.length) groups.push({ key: 'pendingDocuments', label: '待審文件', items: pendingDocuments, viewAll: { target: 'documents', filter: 'submitted' } });

  // 逾期與受阻：沿用原總覽今日工作佇列的判斷（受阻、逾期或今天到期的待辦），
  // 再併入到期提醒裡已逾期的項目（data.expiryReminders，提醒鈴鐺同一份資料）。
  const overdueTasks = (data.tasks || [])
    .filter(task => task.status !== 'done' && (task.status === 'blocked' || (task.due_date && dateText(task.due_date) <= todayText)))
    .sort((a, b) => {
      const priority = task => { const due = dateText(task.due_date); return due && due < todayText ? 0 : due === todayText ? 1 : 2; };
      return priority(a) - priority(b) || dateText(a.due_date).localeCompare(dateText(b.due_date));
    })
    .map(task => {
      const due = dateText(task.due_date);
      return {
        key: `task:${task.id}`,
        kind: 'task',
        caseId: task.case_id,
        title: task.title || '',
        caseNumber: task.case_number || '',
        workerName: task.worker_name || '',
        blocked: task.status === 'blocked',
        dueToday: due === todayText,
        daysLate: due && due < todayText ? daysBetween(due, todayText) : 0,
      };
    });
  const overdueExpiry = (data.expiryReminders || [])
    .filter(item => item.overdue)
    .map(item => ({
      key: `expiry:${item.kind}:${item.workerId}`,
      kind: 'expiry',
      workerId: item.workerId,
      workerName: item.workerName || '',
      dueOn: item.dueOn || '',
      daysLate: Math.abs(Number(item.daysLeft) || 0),
    }));
  const overdue = [...overdueTasks, ...overdueExpiry];
  if (overdue.length) groups.push({ key: 'overdue', label: '逾期與受阻', items: overdue, viewAll: { target: 'tasks', filter: 'overdueTasks' } });

  // 未指派案件：進行中但尚未指派負責業務。
  const unassigned = cases
    .filter(item => item.status === 'open' && !item.assigned_member_id)
    .map(item => ({
      key: `unassigned:${item.id}`,
      kind: 'case',
      caseId: item.id,
      caseNumber: item.case_number || '',
      workerName: item.worker_name || '',
      employerName: item.employer_name || '',
    }));
  if (unassigned.length) groups.push({ key: 'unassigned', label: '未指派案件', items: unassigned, viewAll: { target: 'cases', filter: 'unassignedCases' } });

  // 缺件待補：進行中案件的必要文件待收件／退件待修正，依案件分組一列。
  const missing = cases
    .filter(item => item.status === 'open')
    .map(item => {
      const docs = requirements.filter(row => row.required && row.applicable
        && ['missing', 'returned'].includes(row.status)
        && (sameId(row.case_id, item.id) || (row.case_id == null && sameId(row.worker_id, item.worker_id))));
      return { item, docs };
    })
    .filter(({ docs }) => docs.length)
    .map(({ item, docs }) => ({
      key: `missing:${item.id}`,
      kind: 'case',
      caseId: item.id,
      caseNumber: item.case_number || '',
      workerName: item.worker_name || '',
      count: docs.length,
      docNames: docs.map(doc => doc.name).filter(Boolean),
    }))
    .sort((a, b) => b.count - a.count);
  if (missing.length) groups.push({ key: 'missing', label: '缺件待補', items: missing, viewAll: { target: 'cases', filter: 'missingCases' } });

  // 聊天未讀：未讀聊天室一列一間，點了直接開該聊天室。
  const unreadChats = (chatRooms || [])
    .filter(room => Number(room.unreadCount) > 0)
    .map(room => ({
      key: `chat:${room.id}`,
      kind: 'chat',
      roomId: room.id,
      title: room.title || '',
      unreadCount: Number(room.unreadCount) || 0,
      lastMessage: room.lastMessage || '',
    }));
  if (unreadChats.length) groups.push({ key: 'chat', label: '聊天未讀', items: unreadChats, viewAll: { target: 'chat', filter: '' } });

  return groups;
}

// 佇列去重（第二輪第 7 項）：6 組例外併成「一列一個對象」。
// 同一案件的待審文件（依工作者）、逾期待辦、到期逾期、未指派、缺件併成一列，
// 每個問題保留在 issues 裡當標籤，畫面逐一給直接處理的動作；沒有進行中案件的
// 工作者（待審文件／到期逾期）併成工作者列；會員申請與聊天室各自一列。
// 組別不再是版面分段，改由畫面用 groups 當標籤篩選；篩選計數＝含該標籤的列數，
// 與總列數、導航徽章同一個單位（列），不再混文件份數／待辦數。
// includeMemberRequests=false 時不列會員申請（仲介管理者不能審核，與舊行為相同）。
export function collectAdminQueueRows(data = {}, { today, chatRooms = [], includeMemberRequests = true } = {}) {
  const groups = collectAdminExceptions(data, { today, chatRooms })
    .filter(group => includeMemberRequests || group.key !== 'memberRequests');
  const cases = data.cases || [];
  const caseById = new Map(cases.map(item => [String(item.id), item]));
  // 工作者 → 進行中案件（待審文件／到期逾期要併入哪一列）；多筆取第一筆進行中。
  const openCaseByWorker = new Map();
  for (const item of cases) {
    if (item.status === 'open' && item.worker_id != null && !openCaseByWorker.has(String(item.worker_id))) {
      openCaseByWorker.set(String(item.worker_id), item);
    }
  }
  const rows = [];
  const rowByKey = new Map();
  const ensureRow = (key, seed) => {
    if (!rowByKey.has(key)) {
      const row = { key, issues: [], groups: [], ...seed };
      rowByKey.set(key, row);
      rows.push(row);
    }
    return rowByKey.get(key);
  };
  const caseRow = caseId => {
    const item = caseById.get(String(caseId));
    return ensureRow(`case:${caseId}`, {
      entity: 'case',
      caseId,
      workerId: item?.worker_id ?? null,
      caseNumber: item?.case_number || '',
      workerName: item?.worker_name || '',
      employerName: item?.employer_name || '',
    });
  };
  const workerRow = (workerId, workerName) => {
    const item = workerId != null ? openCaseByWorker.get(String(workerId)) : null;
    if (item) return caseRow(item.id);
    return ensureRow(`worker:${workerId}`, { entity: 'worker', workerId, workerName: workerName || '' });
  };

  for (const group of groups) {
    for (const item of group.items) {
      let row;
      if (item.kind === 'member') {
        row = ensureRow(`member:${item.memberId}`, { entity: 'member', memberId: item.memberId, name: item.name });
      } else if (item.kind === 'chat') {
        row = ensureRow(`chat:${item.roomId}`, { entity: 'chat', roomId: item.roomId, title: item.title });
      } else if (item.kind === 'documents' || item.kind === 'expiry') {
        row = workerRow(item.workerId, item.workerName);
      } else if (item.caseId != null) {
        row = caseRow(item.caseId);
      } else {
        row = ensureRow(item.key, { entity: 'case', caseId: null, caseNumber: item.caseNumber || '', workerName: item.workerName || '' });
      }
      // 列標題缺欄位時用問題本身補（例如待辦帶的案件編號／工作者名）。
      if (!row.caseNumber && item.caseNumber) row.caseNumber = item.caseNumber;
      if (!row.workerName && item.workerName) row.workerName = item.workerName;
      if (!row.employerName && item.employerName) row.employerName = item.employerName;
      row.issues.push({ group: group.key, groupLabel: group.label, ...item });
      if (!row.groups.includes(group.key)) row.groups.push(group.key);
    }
  }
  return rows;
}

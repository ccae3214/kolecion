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
// setActive 跳轉（總覽統計卡、提醒、會員申請、仲介目錄）都走這裡集中相容：
// overview／documents 併入待處理的子檢視，三個工作區併入工作區子分頁，
// 名冊四舊值與 workflow／tasks 沿用改版 5-6 的映射。未知值回 null。
const ROSTER_VIEWS = ['employers', 'workers', 'agencies', 'members'];
const WORKSPACE_VIEWS = ['taiwanAgencyWorkspace', 'philippinesAgencyWorkspace', 'training'];
export function resolveAdminNav(value) {
  if (ROSTER_VIEWS.includes(value)) return { active: 'roster', rosterView: value };
  if (value === 'workflow' || value === 'tasks') return { active: 'cases', caseView: value };
  if (value === 'overview') return { active: 'pending', pendingView: 'overview' };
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

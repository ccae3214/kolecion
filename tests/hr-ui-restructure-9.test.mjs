import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectAdminExceptions, resolveAdminNav } from '../src/lib/hr-admin-pending.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const management = read('src/components/HrManagement.jsx');
const navBlock = management.slice(management.indexOf('const NAV = ['), management.indexOf('];', management.indexOf('const NAV = [')));
const navIds = [...navBlock.matchAll(/\{ id: '([^']+)'/g)].map(match => match[1]);

test('改版9：管理員導航 9→6，文件與三個工作區收進子檢視', () => {
  assert.deepEqual(navIds, ['pending', 'cases', 'chat', 'roster', 'workspaces', 'activity']);
  for (const merged of ['overview', 'documents', 'taiwanAgencyWorkspace', 'philippinesAgencyWorkspace', 'training']) {
    assert.ok(!navIds.includes(merged), `NAV 不再有 ${merged}`);
  }
  for (const [id, label] of [['pending', '待處理'], ['cases', '案件'], ['chat', '聊天'], ['roster', '名冊'], ['workspaces', '工作區'], ['activity', '操作紀錄']]) {
    assert.ok(navBlock.includes(`{ id: '${id}', label: '${label}'`), `導航 ${label}`);
  }
  // 手機底部列 6 項全部直接排，操作紀錄不收進「更多」（只剩一項多點一層沒必要）。
  assert.deepEqual(navIds, ['pending', 'cases', 'chat', 'roster', 'workspaces', 'activity']);
  assert.ok(management.includes('<HrMobileNavMore total={visibleNav.length}'), '手機更多按鈕用同一份 NAV，6 項不顯示');
  // 工作區入口只有系統管理者看得到（原三個工作區的權限不變）。
  assert.ok(navBlock.includes("{ id: 'workspaces', label: '工作區', icon: Building2, adminOnly: true }"));
  assert.ok(management.includes("active==='workspaces'&&data.role==='admin'"), '工作區渲染仍限系統管理者');
  for (const [id, label] of [['taiwanAgencyWorkspace', '台灣仲介工作區'], ['philippinesAgencyWorkspace', '菲律賓仲介工作區'], ['training', '訓練中心工作區']]) {
    assert.ok(management.includes(`{ id: '${id}', label: '${label}' }`), `工作區子分頁 ${label}`);
  }
  assert.ok(management.includes("workspaceView==='taiwanAgencyWorkspace'?<HrAdminAgencyWorkspace data={data} type=\"taiwan\"/>"), '台灣仲介工作區原元件');
  assert.ok(management.includes("workspaceView==='philippinesAgencyWorkspace'?<HrAdminAgencyWorkspace data={data} type=\"philippines\"/>"), '菲律賓仲介工作區原元件');
  assert.ok(management.includes('<HrTrainingCenterWorkspace/>'), '訓練中心工作區原元件');
});

test('改版9＋第二輪8：待處理首頁是例外佇列，文件審核為切換檢視，舊總覽退役', () => {
  for (const [id, label] of [['queue', '例外佇列'], ['documents', '文件審核']]) {
    assert.ok(management.includes(`{ id: '${id}', label: '${label}' }`), `待處理檢視 ${label}`);
  }
  assert.ok(management.includes("useState('pending')"), '首頁預設待處理');
  assert.ok(management.includes("pendingView==='queue'?<><PendingQueue"), '例外佇列為預設檢視（加頁尾）');
  assert.ok(management.includes(":<DocumentList rows={quickFilter==='pendingDocuments'"), '文件審核原元件併入待處理');
  // 舊總覽退役（第二輪第 8 項）：統計卡與鏡像佇列刪除，行事曆／最近更新併入佇列頁尾。
  assert.ok(!management.includes('OverviewStatCards') && !management.includes('<Overview '), '總覽統計卡與鏡像佇列刪除');
  assert.ok(!management.includes("{ id: 'overview', label: '總覽' }"), '待處理不再有總覽子檢視');
  assert.ok(management.includes('<QueueFooter data={data}'), '行事曆／最近更新併入佇列頁尾');
  assert.ok(!management.includes("active==='overview'") && !management.includes("active==='documents'"), '不再有獨立總覽／文件分頁');
  // 統計降為小字，佇列每列直接處理。
  assert.ok(management.includes('styles.queueStats'), '統計小字');
  assert.ok(management.includes('collectAdminQueueRows(data,{chatRooms,includeMemberRequests:'), '佇列資料來自現有 data，去重成一列一對象');
  assert.ok(management.includes("fetch('/api/hr/chat'"), '聊天未讀沿用既有 API，不新造');
  assert.ok(management.includes('openPendingDocuments'), '待審文件列直達文件審核檢視');
});

test('改版9：舊分頁記憶相容映射（sessionStorage hr-admin-active）', () => {
  assert.deepEqual(resolveAdminNav('overview'), { active: 'pending', pendingView: 'queue' }, '舊總覽記憶映射到待處理佇列');
  assert.deepEqual(resolveAdminNav('documents'), { active: 'pending', pendingView: 'documents' });
  assert.deepEqual(resolveAdminNav('pending'), { active: 'pending', pendingView: 'queue' });
  assert.deepEqual(resolveAdminNav('taiwanAgencyWorkspace'), { active: 'workspaces', workspaceView: 'taiwanAgencyWorkspace' });
  assert.deepEqual(resolveAdminNav('philippinesAgencyWorkspace'), { active: 'workspaces', workspaceView: 'philippinesAgencyWorkspace' });
  assert.deepEqual(resolveAdminNav('training'), { active: 'workspaces', workspaceView: 'training' });
  assert.deepEqual(resolveAdminNav('workspaces'), { active: 'workspaces' });
  // 改版 5-6 的舊值映射不回歸。
  assert.deepEqual(resolveAdminNav('members'), { active: 'roster', rosterView: 'members' });
  assert.deepEqual(resolveAdminNav('employers'), { active: 'roster', rosterView: 'employers' });
  assert.deepEqual(resolveAdminNav('workflow'), { active: 'cases', caseView: 'workflow' });
  assert.deepEqual(resolveAdminNav('tasks'), { active: 'cases', caseView: 'tasks' });
  assert.deepEqual(resolveAdminNav('cases'), { active: 'cases' });
  assert.deepEqual(resolveAdminNav('chat'), { active: 'chat' });
  assert.deepEqual(resolveAdminNav('activity'), { active: 'activity' });
  assert.equal(resolveAdminNav('nope'), null);
  // setActive 與讀回記憶都走同一份映射；子檢視切換存回舊值格式。
  assert.ok(management.includes('const resolved = resolveAdminNav(value);'), 'setActive 集中映射');
  assert.ok(management.includes("if (saved && resolveAdminNav(saved)) setActive(saved);"), '舊記憶讀回映射');
  assert.ok(management.includes("sessionStorage.setItem('hr-admin-active', view === 'queue' ? 'pending' : view)"), '待處理子檢視持久化');
  // 舊跳轉（documents／tasks／employers／workers）仍由映射接住。
  assert.ok(management.includes("openPendingDocuments"), '待審文件列直達文件審核');
});

test('改版9：例外佇列只列需要人處理的事，一列一事', () => {
  const data = {
    members: [
      { id: 1, display_name: '申請人甲', role: null, active: true, requested_role: 'worker', requested_agency_name: '菲仲' },
      { id: 2, display_name: '已核准', role: 'worker', active: true },
      { id: 3, display_name: '停用申請', role: null, active: false, requested_role: 'employer' },
    ],
    cases: [
      { id: 10, case_number: 'C-10', worker_id: 100, worker_name: '工人甲', employer_name: '雇主甲', status: 'open', assigned_member_id: null },
      { id: 11, case_number: 'C-11', worker_id: 101, worker_name: '工人乙', employer_name: '雇主乙', status: 'open', assigned_member_id: 5 },
      { id: 12, case_number: 'C-12', worker_id: 102, worker_name: '工人丙', employer_name: '雇主丙', status: 'closed', assigned_member_id: null },
    ],
    requirements: [
      { id: 1, worker_id: 100, worker_name: '工人甲', case_id: 10, name: '護照', status: 'submitted', required: true, applicable: true },
      { id: 2, worker_id: 100, worker_name: '工人甲', case_id: 10, name: '體檢表', status: 'submitted', required: true, applicable: true },
      { id: 3, worker_id: 101, worker_name: '工人乙', case_id: 11, name: '良民證', status: 'missing', required: true, applicable: true },
      { id: 4, worker_id: 101, worker_name: '工人乙', case_id: 11, name: '選配文件', status: 'missing', required: false, applicable: true },
      { id: 5, worker_id: 102, worker_name: '工人丙', case_id: 12, name: '護照', status: 'returned', required: true, applicable: true },
      { id: 6, worker_id: 101, worker_name: '工人乙', case_id: 11, name: '已核准文件', status: 'approved', required: true, applicable: true },
    ],
    tasks: [
      { id: 1, case_id: 10, case_number: 'C-10', worker_name: '工人甲', title: '逾期待辦', status: 'todo', due_date: '2026-12-18' },
      { id: 2, case_id: 11, case_number: 'C-11', worker_name: '工人乙', title: '受阻待辦', status: 'blocked', due_date: null },
      { id: 3, case_id: 11, case_number: 'C-11', worker_name: '工人乙', title: '未來待辦', status: 'todo', due_date: '2026-12-25' },
      { id: 4, case_id: 11, case_number: 'C-11', worker_name: '工人乙', title: '已完成', status: 'done', due_date: '2026-12-01' },
    ],
    expiryReminders: [
      { kind: 'medical', workerId: 101, workerName: '工人乙', dueOn: '2026-12-19', overdue: true, daysLeft: -2 },
      { kind: 'passport', workerId: 100, workerName: '工人甲', dueOn: '2026-12-28', overdue: false, daysLeft: 7 },
    ],
  };
  const groups = collectAdminExceptions(data, {
    today: '2026-12-21',
    chatRooms: [
      { id: 7, title: '聊天室甲', unreadCount: 3, lastMessage: '你好' },
      { id: 8, title: '聊天室乙', unreadCount: 0, lastMessage: '' },
    ],
  });
  assert.deepEqual(groups.map(group => group.key), ['memberRequests', 'pendingDocuments', 'overdue', 'unassigned', 'missing', 'chat']);
  const byKey = Object.fromEntries(groups.map(group => [group.key, group.items]));
  assert.deepEqual(byKey.memberRequests.map(item => item.memberId), [1], '只有啟用中的待審核申請');
  assert.equal(byKey.pendingDocuments.length, 1, '待審文件依工作者分組');
  assert.equal(byKey.pendingDocuments[0].count, 2);
  assert.deepEqual(byKey.overdue.map(item => item.kind), ['task', 'task', 'expiry'], '逾期／受阻待辦＋到期逾期，未來與已完成不列');
  assert.equal(byKey.overdue[0].daysLate, 3);
  assert.deepEqual(byKey.unassigned.map(item => item.caseId), [10], '結案案件不算未指派');
  assert.deepEqual(byKey.missing.map(item => item.caseId), [11], '缺件只算進行中案件的必要文件');
  assert.equal(byKey.missing[0].count, 1, '非必要文件不算缺件');
  assert.deepEqual(byKey.chat.map(item => item.roomId), [7], '只有未讀聊天室');
  // 沒有例外時佇列是空的，畫面只剩小字統計。
  assert.deepEqual(collectAdminExceptions({ members: [], cases: [], requirements: [], tasks: [] }, { today: '2026-12-21' }), []);
});

test('改版9：新文案三語與導覽 tour 同步', () => {
  const translations = read('src/lib/hr-translations.jsx');
  for (const text of ['"聊天": "Chat"', '"例外佇列": "Exception queue"', '"文件審核": "Document review"', '"待審核會員申請"', '"逾期與受阻"', '"未指派案件"', '"缺件待補"', '"聊天未讀"']) {
    assert.ok(translations.includes(text), `英文文案 ${text}（Filipino 沿用 tlText 轉換）`);
  }
  const onboarding = read('src/lib/hr-onboarding.js');
  assert.ok(onboarding.includes('[data-tour="nav-pending"]'), 'tour 指向待處理');
  assert.ok(onboarding.includes('[data-tour="nav-workspaces"]'), 'tour 指向工作區');
  assert.ok(!onboarding.includes('nav-overview') && !onboarding.includes('nav-documents') && !onboarding.includes('nav-training'), 'tour 不再指向舊入口');
});

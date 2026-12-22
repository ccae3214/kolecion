import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { collectAdminExceptions, collectAdminQueueRows, resolveAdminNav } from '../src/lib/hr-admin-pending.js';
import { inboxTargetUrl, isLiveExpiryInboxDuplicate } from '../src/lib/hr-inbox.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const management = read('src/components/HrManagement.jsx');
const reminders = read('src/components/HrReminders.jsx');

const data = {
  members: [{ id: 1, display_name: '申請人甲', role: null, active: true, requested_role: 'worker', requested_agency_name: '菲仲' }],
  cases: [
    { id: 10, case_number: 'C-10', worker_id: 100, worker_name: '工人甲', employer_name: '雇主甲', status: 'open', assigned_member_id: null },
    { id: 11, case_number: 'C-11', worker_id: 101, worker_name: '工人乙', employer_name: '雇主乙', status: 'open', assigned_member_id: 5 },
  ],
  requirements: [
    { id: 1, worker_id: 100, worker_name: '工人甲', case_id: 10, name: '護照', status: 'submitted', required: true, applicable: true },
    { id: 2, worker_id: 100, worker_name: '工人甲', case_id: 10, name: '體檢表', status: 'missing', required: true, applicable: true },
    { id: 3, worker_id: 999, worker_name: '無案件工人', case_id: null, name: '良民證', status: 'submitted', required: true, applicable: true },
  ],
  tasks: [{ id: 1, case_id: 10, case_number: 'C-10', worker_name: '工人甲', title: '逾期待辦', status: 'todo', due_date: '2026-12-18' }],
  expiryReminders: [{ kind: 'medical', workerId: 100, workerName: '工人甲', dueOn: '2026-12-19', overdue: true, daysLeft: -2 }],
};
const chatRooms = [{ id: 7, title: '聊天室甲', unreadCount: 3, lastMessage: '你好' }];

test('第二輪7：佇列去重一案件一列，多個問題併列標籤', () => {
  const groups = collectAdminExceptions(data, { today: '2026-12-21', chatRooms });
  assert.deepEqual(groups.map(group => group.key), ['memberRequests', 'pendingDocuments', 'overdue', 'unassigned', 'missing', 'chat'], '6 組結構保留');
  const rows = collectAdminQueueRows(data, { today: '2026-12-21', chatRooms });
  // 會員申請 1 列＋案件 C-10 1 列（待審文件／逾期／到期／未指派／缺件併列）＋無案件工作者 1 列＋聊天 1 列。
  assert.equal(rows.length, 4);
  const caseRow = rows.find(row => row.entity === 'case');
  assert.equal(caseRow.caseId, 10);
  assert.deepEqual(caseRow.groups, ['pendingDocuments', 'overdue', 'unassigned', 'missing']);
  assert.equal(caseRow.issues.length, 5, '待審文件＋逾期待辦＋到期逾期＋未指派＋缺件');
  assert.equal(caseRow.employerName, '雇主甲');
  const workerRow = rows.find(row => row.entity === 'worker');
  assert.equal(workerRow.workerId, 999, '沒有進行中案件的工作者自成一列');
  // 標籤篩選計數＝含該標籤的列數，與總列數同一單位。
  for (const group of groups) {
    const count = rows.filter(row => row.groups.includes(group.key)).length;
    assert.ok(count <= rows.length, `${group.key} 篩選列數不超過總列數`);
  }
  assert.equal(rows.filter(row => row.groups.includes('overdue')).length, 1, '逾期兩件事同列，篩選只剩 1 列');
  // 仲介管理者不列會員申請（權限不變）。
  assert.equal(collectAdminQueueRows(data, { today: '2026-12-21', chatRooms, includeMemberRequests: false }).length, 3);
  assert.deepEqual(collectAdminQueueRows({ members: [], cases: [], requirements: [], tasks: [] }, { today: '2026-12-21' }), []);
});

test('第二輪3：統計小字標單位、導航總數徽章、空狀態面板與下一步入口', () => {
  for (const text of ['列需要處理（', '個問題）', '進行中案件 ${counts.open_cases??0} 件', '待審文件 ${counts.pending_documents??0} 份', '未完成待辦 ${counts.pending_tasks??0} 件', '雇主 ${counts.employers??0} 家', '工作者 ${counts.workers??0} 人']) {
    assert.ok(management.includes(text), `統計單位 ${text}`);
  }
  assert.ok(management.includes('const pendingTotal = data ? collectAdminQueueRows(data, { chatRooms'), '徽章總數＝佇列列數');
  assert.ok(management.includes("id==='pending'&&pendingTotal>0"), '待處理導航徽章');
  assert.ok(management.includes('styles.navBadge'), '徽章樣式');
  assert.ok(management.includes('styles.queueEmptyPanel'), '空狀態面板');
  assert.ok(management.includes("open('cases')") && management.includes("openDocuments('')") && management.includes("open('members')"), '空狀態下一步入口');
  assert.ok(management.includes('QUEUE_FILTERS') && management.includes('aria-pressed={filter==='), '組別改標籤篩選');
  // 每列直接處理動作保留，同落點去重。
  for (const action of ['審核申請', '審核文件', '處理案件', '開啟聊天']) assert.ok(management.includes(`action:'${action}'`), `列動作 ${action}`);
});

test('第二輪5：鈴鐺收件匣列跳 payload url，到期雙列去重只留即時列', () => {
  assert.equal(inboxTargetUrl({ payload: { url: '/hr?memberRequest=9' } }), '/hr?memberRequest=9');
  assert.equal(inboxTargetUrl({ payload: { url: '/hr' } }), '/hr');
  assert.equal(inboxTargetUrl({ payload: { url: 'https://example.com' } }), null, '外部網址不跳');
  assert.equal(inboxTargetUrl({ payload: {} }), null, '面試通知等無 url 只標已讀');
  const live = [{ kind: 'medical', workerId: 100, workerName: '工人甲', dueOn: '2026-12-19', overdue: true, daysLeft: -2 }];
  const duplicate = { payload: { tag: 'hr-expiry-medical', url: '/hr', texts: { zh: '⏰ 體檢已過期\n工人甲：期限 2026-12-19（逾期 2 天）。', en: 'Medical expired\n工人甲: due 2026-12-19.' } } };
  assert.equal(isLiveExpiryInboxDuplicate(duplicate, live), true, '即時列還在，收件匣列重複');
  assert.equal(isLiveExpiryInboxDuplicate(duplicate, []), false, '到期解除後收件匣列回來當歷史');
  assert.equal(isLiveExpiryInboxDuplicate({ payload: { tag: 'hr-expiry-medical', texts: { zh: '工人乙：期限 2026-12-19' } } }, live), false, '別人的到期通知不誤刪');
  assert.equal(isLiveExpiryInboxDuplicate({ payload: { tag: 'hr-member-request', texts: { zh: '工人甲 2026-12-19' } } }, live), false);
  assert.ok(reminders.includes('openInboxItem(item)'), '收件匣列點了跳轉');
  assert.ok(reminders.includes('window.location.assign(url)'), '跳到 payload url');
  assert.ok(reminders.includes('isLiveExpiryInboxDuplicate(item, expiryReminders)'), '到期雙列去重');
  assert.ok(reminders.includes('inbox.unread - duplicateExpiryUnread'), '未讀徽章不重複計');
});

test('第二輪8：舊總覽退役併入佇列頁尾，會員申請鈴鐺刪除只留提醒一顆', () => {
  assert.deepEqual(resolveAdminNav('overview'), { active: 'pending', pendingView: 'queue' }, '舊分頁記憶 overview 映射到待處理佇列');
  assert.ok(!management.includes("{ id: 'overview', label: '總覽' }"), '總覽子檢視刪除');
  assert.ok(!management.includes('OverviewStatCards') && !management.includes('function Overview('), '統計卡與鏡像佇列刪除');
  assert.ok(management.includes('function QueueFooter') && management.includes('<HrAdminCalendar data={data}'), '行事曆併入佇列頁尾');
  assert.ok(management.includes('最近更新案件'), '最近更新併入佇列頁尾');
  assert.ok(!management.includes('HrMemberRequestNotifications'), '會員申請鈴鐺刪除');
  assert.ok(!existsSync(new URL('../src/components/HrMemberRequestNotifications.jsx', import.meta.url)), '鈴鐺元件檔刪除');
  assert.ok(management.includes('<HrReminders data={data} variant="bell"'), '頂欄只留提醒鈴鐺');
  // 會員申請仍可由佇列列與通知連結（?memberRequest=）處理，功能不變。
  assert.ok(management.includes('openMemberRequest') && management.includes("searchParams.get('memberRequest')"), '會員申請處理入口保留');
});

test('第二輪三語：新文案英文同步（Filipino 沿用 tlText／pickLang）', () => {
  const translations = read('src/lib/hr-translations.jsx');
  assert.ok(translations.includes('"只看需要人處理的例外，一列一個對象、點了直接處理；文件審核在上方切換。"'), '待處理副標英文');
  for (const text of ['rows to handle', 'hanay na aasikasuhin', 'View open cases', 'Tingnan ang bukas na kaso']) {
    assert.ok(management.includes(text), `三語文案 ${text}`);
  }
});

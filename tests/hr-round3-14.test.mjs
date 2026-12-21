import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agencyTodayList } from '../src/lib/hr-agency-today.js';
import { canManageStep, isHiddenStep } from '../src/lib/hr-case-flow.js';
import { caseContextActions, presentCaseContext } from '../src/lib/hr-chat-case-context.js';
import { tlText } from '../src/lib/language.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = n => new Date(Date.now() - n * DAY).toISOString();

const agencyData = (overrides = {}) => ({
  role: 'agency', agencyType: 'philippines', agencyId: 2,
  cases: [
    { id: 9, status: 'open', case_number: 'C-9', worker_name: 'Ana', employer_name: '李家', worker_id: 5, updated_at: daysAgo(10) },
    { id: 10, status: 'open', case_number: 'C-10', worker_name: 'Ben', employer_name: '王家', worker_id: 6, updated_at: daysAgo(0) },
  ],
  jobOrders: [], orderAgencies: [], orderRoutes: [], orderCandidates: [],
  applicationSteps: [{ case_id: 9, step_key: 'passport', updated_at: daysAgo(10) }],
  workers: [{ id: 5, name: 'Ana' }, { id: 6, name: 'Ben' }],
  requirements: [
    { id: 1, worker_id: 5, case_id: 9, name: '護照', status: 'missing', applicable: true },
    { id: 2, worker_id: 5, case_id: 9, name: 'PSA 出生證明', status: 'submitted', applicable: true },
    { id: 3, worker_id: 6, case_id: 10, name: '護照', status: 'missing', applicable: true },
  ],
  tasks: [],
  expiryReminders: [
    { kind: 'medical', workerId: 5, workerName: 'Ana', dueOn: '2026-12-20', daysLeft: -1, overdue: true },
    { kind: 'contract', workerId: 5, workerName: 'Ana', dueOn: '2026-12-28', daysLeft: 7, overdue: false },
  ],
  agencyProfileGaps: [],
  ...overrides,
});

test('第三輪14-1：今天要推同一工作者缺件+待審+到期+停滯併一列，標籤併列、每項動作保留', () => {
  const { items } = agencyTodayList(agencyData());
  const ana = items.filter(item => item.workerId === 5);
  assert.equal(ana.length, 1, 'Ana 只剩一列（以前四到五列）');
  assert.deepEqual(ana[0].kinds, ['expiry', 'stalled', 'missing', 'review'], '問題標籤併列且去重');
  assert.equal(ana[0].issues.length, 5, '兩項到期各自保留在 issues');
  assert.equal(ana[0].workerName, 'Ana');
  assert.equal(ana[0].caseNumber, 'C-9');
  // 每項問題的落點（tab＋target）與去重前一致，動作不丟。
  const byKind = Object.fromEntries(ana[0].issues.map(issue => [issue.kind, issue]));
  assert.equal(byKind.missing.tab, 'documents');
  assert.deepEqual(byKind.missing.target, { workerId: 5, caseId: 9, docFilter: 'missing' });
  assert.deepEqual(byKind.review.target, { workerId: 5, caseId: 9, docFilter: 'submitted' });
  assert.deepEqual(byKind.stalled.target, { caseId: 9 });
  assert.equal(byKind.expiry.tab, 'process');
  // 列的主動作＝優先序最高的問題（逾期到期），列數＝去重後列數。
  assert.equal(ana[0].kind, 'expiry');
  assert.equal(items.length, 2, 'Ana 一列＋Ben 一列，計數口徑一致');
  const ben = items.find(item => item.workerId === 6);
  assert.deepEqual(ben.kinds, ['missing'], '不同工作者不併列');
});

test('第三輪14-1：聊天未讀、機構資料、停滯需求單不併入工作者列；共用元件三語標籤', () => {
  const { items } = agencyTodayList(
    agencyData({ agencyProfileGaps: ['phone'] }),
    [{ id: 3, title: 'C-9', unreadCount: 2, lastMessage: 'hi', lastMessageAt: '2026-12-21T09:00:00Z' }],
  );
  assert.equal(items.filter(item => item.kind === 'chat').length, 1, '聊天未讀各自一列');
  assert.ok(items.some(item => item.profileGaps), '機構資料待補各自一列');
  assert.equal(items.filter(item => item.workerId === 5).length, 1);
  const today = read('src/components/HrAgencyToday.jsx');
  assert.match(today, /item\.kinds\.map\(kind =>/, '標籤併列渲染');
  assert.match(today, /onNavigate\(issue\.tab, issue\.target\)/, '每項問題保留自己的動作');
  assert.match(today, /onNavigate\(item\.tab, item\.target\)/, '列主動作保留');
  for (const text of ['個問題', 'issue', 'isyu']) assert.ok(today.includes(text), `三語問題計數缺 ${text}`);
  // 成員端與管理員代入版共用同一元件＋同一 lib，去重兩邊都生效。
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /<HrAgencyToday data=\{data\} onNavigate=\{navigateWithTarget\} \/>/, '管理員代入版');
  assert.match(tabs, /<HrAgencyToday data=\{data\} onNavigate=\{navigateWithTarget\} chatUnread \/>/, '成員端');
});

test('第三輪14-2：抽屜申請程序可編，沿用既有 API 與負責方權限，台灣隱藏不變、actual_entry 可登錄', () => {
  // 權限單位：管理員全部、仲介依負責方、其他角色不可編。
  assert.equal(canManageStep('admin', null, 'entry_notification'), true, '管理員全部步驟可編');
  assert.equal(canManageStep('agency', 'philippines', 'visa'), true);
  assert.equal(canManageStep('agency', 'philippines', 'employer_approval_submit'), false, '台灣負責步驟菲仲不可編');
  assert.equal(canManageStep('agency', 'taiwan', 'employer_approval_submit'), true);
  assert.equal(canManageStep('agency', 'taiwan', 'visa'), false);
  assert.equal(canManageStep('agency', 'philippines', 'actual_entry'), true, '實際入境兩種仲介都可登錄');
  assert.equal(canManageStep('agency', 'taiwan', 'actual_entry'), true);
  assert.equal(canManageStep('worker', null, 'actual_entry'), false);
  assert.equal(canManageStep('employer', null, 'passport'), false);
  // 台灣事項隱藏規則不變，actual_entry 不被隱藏。
  assert.equal(isHiddenStep('entry_notification'), true);
  assert.equal(isHiddenStep('actual_entry'), false);

  const management = read('src/components/HrManagement.jsx');
  const drawer = management.slice(management.indexOf('function CaseDrawer'));
  assert.match(drawer, /visibleSteps\(\(data\.applicationSteps\|\|\[\]\)/, '抽屜沿用台灣事項隱藏');
  assert.match(drawer, /<HrProcessRoutes steps=\{applicationSteps\} canEditStep=\{step=>canManageStep\(data\.role,data\.agencyType,step\.step_key\)\}/, '共用程序元件＋負責方權限');
  assert.match(drawer, /type:'application-step',caseId:step\.case_id,stepKey:step\.step_key/, '沿用既有單步儲存 API');
  assert.match(drawer, /type:'application-steps',caseId:item\.id/, '多步一次儲存沿用既有 API');
  assert.doesNotMatch(drawer, /stepDetailLabel\(step\.step_key/, '唯讀程序列已移除');
  // update() 儲存後 load() 刷新，抽屜資料即時更新。
  assert.match(management, /async function update\(payload\) \{[\s\S]*?await load\(\);/, '儲存後刷新');
  // 後端權限不放寬：application-step 仍 canManageStep 把關。
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /if \(!canManageStep\(principal\.role, principal\.agency_type, stepKey\)\)/, '後端負責方把關不變');
});

test('第三輪14-3：聊天案件面板跳轉入口依角色顯示，無權限不顯示、後端不放寬', () => {
  assert.deepEqual(caseContextActions({ role: 'admin' }), ['caseDrawer', 'workerProgress', 'documentReview']);
  for (const role of ['agency', 'employer', 'worker']) {
    assert.deepEqual(caseContextActions({ role }), ['workerProgress', 'documentReview'], `${role} 無案件抽屜（管理頁專屬）`);
  }
  for (const role of ['training_center', null, undefined]) {
    assert.deepEqual(caseContextActions({ role }), [], '進不了案件房的角色不給入口');
  }
  const context = presentCaseContext({
    caseRow: { id: 9, worker_id: 5, case_number: 'C-9', worker_name: 'Ana', employer_name: '李家', status: 'open', stage: 'documents' },
    steps: [], documents: [],
  });
  assert.equal(context.caseId, 9);
  assert.equal(context.workerId, 5);

  const route = read('src/app/api/hr/chat/route.js');
  assert.match(route, /actions:caseContextActions\(principal\)/, '入口由後端依角色決定');
  assert.ok(route.indexOf('accessibleRoom(query, Number(roomId),principal,session)') < route.indexOf("searchParams.get('caseContext')==='1'"), '先房間權限把關');

  const chat = read('src/components/HrChat.jsx');
  assert.match(chat, /\(info\.actions\|\|\[\]\)\.length>0/, '只渲染後端給的入口');
  assert.match(chat, /new CustomEvent\('hr:open-case-target'/, '跳轉事件');
  // 唯讀資訊保留：進度與文件區塊還在。
  assert.match(chat, /info\.progress\.steps\.map/, '進度唯讀資訊保留');
  assert.match(chat, /info\.documents\.items\.map/, '文件唯讀資訊保留');
  for (const [zh, en] of [['開啟案件工作區', 'Open case workspace'], ['工作者進度', 'Worker progress'], ['文件審核', 'Document review']]) {
    assert.ok(chat.includes(zh) && chat.includes(`'${en}'`), `三語缺 ${zh}/${en}`);
    assert.notEqual(tlText(en), en, `菲律賓語字典缺 ${en}`);
  }
  // 三個落點都有監聽：管理頁抽屜／文件審核、成員端分頁、仲介共用分頁定位。
  const management = read('src/components/HrManagement.jsx');
  assert.match(management, /addEventListener\('hr:open-case-target'/);
  assert.match(management, /setSelectedCase\(item\)/, '管理員開案件抽屜');
  assert.match(management, /openPendingDocuments\(workerName/, '管理員跳文件審核定位工作者');
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /addEventListener\('hr:open-case-target'/);
  assert.match(portal, /resolveWorkspaceTab\('process'/, '成員端跳來台程序');
  assert.match(portal, /resolveWorkspaceTab\('documents'/, '成員端跳文件');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /navigateWithTarget\('process', \{ caseId/, '仲介跳程序定位案件');
  assert.match(tabs, /navigateWithTarget\('documents', \{ caseId/, '仲介跳文件定位工作者');
});

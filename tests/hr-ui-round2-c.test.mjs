import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agencyTodayList } from '../src/lib/hr-agency-today.js';
import { collectAdminExceptions } from '../src/lib/hr-admin-pending.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = n => new Date(Date.now() - n * DAY).toISOString();

test('第二輪6：今天要推每列帶 target 定位（工作者／案件／需求單／文件篩選）', () => {
  const { items } = agencyTodayList({
    role: 'agency', agencyType: 'philippines', agencyId: 2,
    cases: [{ id: 9, status: 'open', case_number: 'C-9', worker_name: 'Ana', employer_name: '李家', worker_id: 5, updated_at: daysAgo(10) }],
    jobOrders: [], orderAgencies: [], orderRoutes: [], orderCandidates: [],
    applicationSteps: [{ case_id: 9, step_key: 'passport', updated_at: daysAgo(10) }],
    workers: [{ id: 5, name: 'Ana' }],
    requirements: [
      { id: 1, worker_id: 5, case_id: 9, name: '護照', status: 'missing', applicable: true, required: true },
      { id: 3, worker_id: 5, case_id: 9, name: 'PSA 出生證明', status: 'submitted', applicable: true, required: true },
    ],
    tasks: [],
    expiryReminders: [{ kind: 'medical', workerId: 5, workerName: 'Ana', dueOn: '2026-12-20', daysLeft: -1, overdue: true }],
    agencyProfileGaps: [],
  });
  // 第三輪第 14 項去重後每項問題在列的 issues 裡，target 定位不變。
  const issues = items.flatMap(item => item.issues);
  const review = issues.find(item => item.kind === 'review');
  assert.deepEqual(review.target, { workerId: 5, caseId: 9, docFilter: 'submitted' });
  const missing = issues.find(item => item.kind === 'missing');
  assert.equal(missing.target.workerId, 5);
  assert.equal(missing.target.docFilter, 'missing');
  const stalled = issues.find(item => item.kind === 'stalled');
  assert.deepEqual(stalled.target, { caseId: 9 });
  const expiry = issues.find(item => item.kind === 'expiry');
  assert.deepEqual(expiry.target, { workerId: 5, caseId: 9 });
  const today = read('src/components/HrAgencyToday.jsx');
  assert.match(today, /onNavigate\(item\.tab, item\.target\)/, '列點擊把 target 帶出去');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /navigateWithTarget/, '分頁共用元件接收定位');
  assert.match(tabs, /focusWorkerId=\{focus\?\.workerId/, '管理員文件分頁定位工作者');
  assert.match(tabs, /process-case-\$\{focus\.caseId\}/, '來台程序捲到該案件');
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /docFocus/, '成員端文件分頁定位工作者＋篩選');
});

test('第二輪6：管理員佇列每組「查看全部」帶篩選', () => {
  const groups = collectAdminExceptions({
    members: [{ id: 1, role: null, active: true, display_name: 'New' }],
    cases: [
      { id: 9, status: 'open', case_number: 'C-9', worker_id: 5, worker_name: 'Ana', assigned_member_id: null },
    ],
    requirements: [
      { id: 1, worker_id: 5, case_id: 9, worker_name: 'Ana', name: '護照', status: 'submitted', applicable: true, required: true },
      { id: 2, worker_id: 5, case_id: 9, worker_name: 'Ana', name: '體檢', status: 'missing', applicable: true, required: true },
    ],
    tasks: [{ id: 1, case_id: 9, status: 'blocked', title: '追件', case_number: 'C-9', worker_name: 'Ana' }],
    expiryReminders: [],
  }, { today: '2026-12-21', chatRooms: [{ id: 3, title: 'C-9', unreadCount: 2 }] });
  const viewAll = Object.fromEntries(groups.map(group => [group.key, group.viewAll]));
  assert.deepEqual(viewAll.memberRequests, { target: 'members', filter: 'pendingMembers' });
  assert.deepEqual(viewAll.pendingDocuments, { target: 'documents', filter: 'submitted' });
  assert.deepEqual(viewAll.overdue, { target: 'tasks', filter: 'overdueTasks' });
  assert.deepEqual(viewAll.unassigned, { target: 'cases', filter: 'unassignedCases' });
  assert.deepEqual(viewAll.missing, { target: 'cases', filter: 'missingCases' });
  const management = read('src/components/HrManagement.jsx');
  assert.match(management, /QUEUE_VIEW_ALL\[filter\]/, '查看全部帶該組篩選（佇列去重後以標籤篩選對應 viewAll 落點）');
  assert.match(management, /initialMissingOnly=\{quickFilter==='missingCases'\}/, '缺件查看全部帶缺件篩選');
  assert.match(management, /initialAssignee=\{quickFilter==='unassignedCases'\?'':null\}/, '未指派查看全部帶未指派篩選');
  assert.match(management, /initialTypeFilter=\{quickFilter==='pendingMembers'\?'pending':null\}/, '會員申請查看全部帶待審篩選');
  assert.match(management, /openDocuments\(issue\.workerName,issue\.workerId\)/, '待審文件列定位到工作者');
});

test('第二輪10：工作者進度頁路線摺疊、文件預設展開需動作的、摘要可點、錨點列', () => {
  const source = read('src/components/HrWorkerProgress.jsx');
  assert.match(source, /PROCESS_ROUTES\.map\(route =>/, '進度依路線分組（對齊會員端）');
  assert.match(source, /routeOfStep\(step\.step_key\)/, '步驟歸路線');
  assert.match(source, /open=\{route\.key === currentRouteKey\}/, '預設只展開進行中的路線');
  assert.match(source, /\['missing', '待收件'.*false\]/, '待收件預設收合');
  assert.match(source, /\['submitted', '待審核'.*true\]/, '待審核預設展開');
  assert.match(source, /jumpTo\('documents-submitted'\)/, '摘要數字可點跳區塊');
  assert.match(source, /styles\.anchorNav/, '錨點導覽列');
  assert.match(source, /onReview=\{onReview\}|cardProps/, '文件審核功能保留');
  assert.match(source, /onSaveStep/, '進度儲存功能保留');
});

test('第二輪11：案件抽屜文件可審核／上傳、聊天與入境文件入口、儲存 sticky、危險動作在底部', () => {
  const management = read('src/components/HrManagement.jsx');
  const drawer = management.slice(management.indexOf('function CaseDrawer'));
  assert.match(drawer, /type:'review',submissionId:requirement\.latest_submission_id,decision:'approved'/, '抽屜內直接核准（沿用既有 API）');
  assert.match(drawer, /decision:'returned',reason:returnReason\.trim\(\)/, '抽屜內退回附原因');
  assert.match(drawer, /addSubmission\(requirement\)/, '抽屜內上傳沿用既有 modal');
  assert.match(drawer, /開啟案件聊天/, '聊天入口');
  assert.match(drawer, /HrWorkerDocumentsZipLink workerId=\{item\.worker_id\} variant="entry"/, '入境文件入口');
  assert.match(drawer, /styles\.drawerSaveBar/, '儲存鈕 sticky 容器');
  assert.match(drawer, /drawerAnchors/, '區塊錨點');
  assert.ok(drawer.indexOf('刪除案件') > drawer.indexOf('案件活動'), '危險動作移到最底部');
  const css = read('src/components/HrManagement.module.css');
  assert.match(css, /\.drawerSaveBar\{position:sticky/, '儲存列 sticky');
});

test('第二輪12：待審文件平列直接核准，保留工作者與階段資訊，其他篩選維持分組', () => {
  const source = read('src/components/HrDocumentReviewList.jsx');
  assert.match(source, /activeFilter === 'submitted'/, '待審篩選走平列');
  assert.match(source, /doc-flat-list/, '平列容器');
  assert.match(source, /doc-flat-meta/, '列上保留工作者名');
  assert.match(source, /stageOfRequirement\(item\.name\)/, '列上保留階段資訊');
  assert.match(source, /renderItem\(item\)/, '審核動作沿用 renderItem（權限不變）');
  assert.match(source, /doc-worker-grid/, '其他篩選維持工作者分組');
  assert.match(source, /focusWorkerId/, '支援外部定位');
});

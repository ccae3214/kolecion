// 第二輪第 14 項（操作紀錄統一）迴歸測試：
// 一份清單元件＋來源篩選，六個操作紀錄元件收斂；管理員四面板合一；
// 雇主紀錄兩份實作合併；空狀態文案統一一套。各角色可見範圍與 API 不變。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  ADMIN_ACTIVITY_SOURCES,
  adminActivitySources,
  normalizeAdminAuditRow,
  normalizeAgencyAuditRow,
  normalizeCaseActivityRow,
  normalizeEmployerLogRow,
  normalizeOrganizationAuditRow,
  normalizeTrainingCenterAuditRow,
  normalizeWorkerLogRow,
} from '../src/lib/hr-activity-log-shared.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = path => existsSync(new URL(`../${path}`, import.meta.url));

test('管理員來源篩選：四面板拆成五個來源；非管理員只剩案件歷程（範圍不變）', () => {
  assert.deepEqual(ADMIN_ACTIVITY_SOURCES, ['admin', 'agency', 'training', 'employer', 'case', 'online', 'system']);
  assert.deepEqual(adminActivitySources(true), ADMIN_ACTIVITY_SOURCES);
  assert.deepEqual(adminActivitySources(false), ['case']);
  const admin = read('src/components/HrAdminActivityLog.jsx');
  // 每個來源打原本的 API 與參數，權限仍由後端決定。
  assert.match(admin, /endpoint="\/api\/hr\/admin-audit"/);
  assert.match(admin, /endpoint="\/api\/hr\/organization-audit" fixedParams=\{\{ kind: 'agency' \}\}/);
  assert.match(admin, /endpoint="\/api\/hr\/organization-audit" fixedParams=\{\{ kind: 'training' \}\}/);
  assert.match(admin, /<HrEmployerActivityLog variant="panel" \/>/);
  assert.match(admin, /staticRows=\{caseRows\}/);
  assert.match(admin, /aria-pressed=\{source === item\}/, '來源篩選是 chips');
  // 管理頁只掛統一入口，不再疊四面板。
  const management = read('src/components/HrManagement.jsx');
  assert.match(management, /active==='activity'&&<><HrAdminActivityLog isAdmin=\{data\.role==='admin'\} caseRows=\{data\.activity\}\/>/);
  assert.doesNotMatch(management, /AdminAuditList|ActivityList|HrOrganizationAuditLog|HrEmployerAuditLog/);
  assert.doesNotMatch(management, /\/api\/hr\/admin-audit/, '系統管理員紀錄的抓取已移到統一入口');
});

test('雇主紀錄只剩一份實作；被合併的元件與重複 CSS 已刪', () => {
  assert.equal(exists('src/components/HrEmployerAuditLog.jsx'), false);
  assert.equal(exists('src/components/HrOrganizationAuditLog.jsx'), false);
  for (const css of ['HrAgencyAuditLog', 'HrEmployerActivityLog', 'HrWorkerActivityLog']) {
    assert.equal(exists(`src/components/${css}.module.css`), false, `${css} 的重複 CSS 已收斂`);
  }
  // 雇主本人／台灣仲介代查／管理員全部，共用同一元件同一支 API。
  const employer = read('src/components/HrEmployerActivityLog.jsx');
  assert.match(employer, /endpoint="\/api\/hr\/employer-log"/);
  assert.match(read('src/components/HrMemberPortal.jsx'), /<HrEmployerActivityLog self\/>/);
  assert.match(read('src/components/HrAgencyWorkspaceTabs.jsx'), /<HrEmployerActivityLog key=\{actEmployer\.id\} employerId=\{actEmployer\.id\} \/>/);
});

test('六個來源都只是共用清單的設定，抓取／分頁／空狀態只在 HrActivityLog 一份', () => {
  for (const file of ['HrAgencyAuditLog', 'HrEmployerActivityLog', 'HrWorkerActivityLog', 'HrTrainingCenterAuditLog']) {
    const src = read(`src/components/${file}.jsx`);
    assert.match(src, /<HrActivityLog/, file);
    assert.doesNotMatch(src, /fetch\(/, `${file} 不再自己抓資料`);
  }
  const list = read('src/components/HrActivityLog.jsx');
  assert.match(list, /fetch\(`\$\{endpoint\}\?\$\{params\}`/);
  // 空狀態文案統一一套：只有共用元件有，其他元件不再各寫一份。
  assert.match(list, /emptyTitle: '尚無操作紀錄'/);
  for (const file of ['HrAgencyAuditLog', 'HrEmployerActivityLog', 'HrWorkerActivityLog', 'HrTrainingCenterAuditLog', 'HrAdminActivityLog']) {
    assert.doesNotMatch(read(`src/components/${file}.jsx`), /沒有符合條件的操作紀錄|目前沒有符合條件的操作紀錄|還沒有操作紀錄/, file);
  }
});

test('各來源列正規化成同一形狀，資訊不遺失', () => {
  const t = { admin: '機構管理者', systemAdmin: '系統管理員代辦', you: '你', actor: '操作者' };
  const agency = normalizeAgencyAuditRow(
    { id: 1, actor_name: '阿明', actor_is_admin: true, actor_is_system_admin: true, action: 'create', summary_zh: '新增工作者', summary_en: 'Created a worker', before_data: { a: 1 }, after_data: { a: 2 }, created_at: '2026-12-21T00:00:00Z' },
    'zh', t);
  assert.equal(agency.title, '阿明');
  assert.deepEqual(agency.badges.map(b => b.label), ['機構管理者', '系統管理員代辦', '新增']);
  assert.deepEqual(agency.changes, { before: { a: 1 }, after: { a: 2 } });

  const employerSelf = normalizeEmployerLogRow(
    { id: 2, employer_name: '王雇主', actor_name: '王雇主', actor_role: 'employer', action: 'login', summary_zh: '登入', summary_en: 'Signed in', created_at: '2026-12-21T00:00:00Z' },
    'en', { you: 'You' }, { self: true });
  assert.equal(employerSelf.title, '', '本人不重複顯示自己的名字當標題');
  assert.equal(employerSelf.actor, 'You');
  assert.equal(employerSelf.summary, 'Signed in');

  const workerStaff = normalizeWorkerLogRow(
    { id: 3, worker_name: '小華', actor_name: '仲介甲', actor_role: 'agency', action: 'upload', summary_zh: '上傳文件', created_at: '2026-12-21T00:00:00Z' },
    'zh', t, { self: false });
  assert.equal(workerStaff.title, '小華');
  assert.equal(workerStaff.actor, '仲介甲');

  const training = normalizeTrainingCenterAuditRow(
    { id: 4, action: 'delete', target_type: 'course', summary: '刪除課程', actor_name: '管理員', actor_kind: 'system_admin', detail: {}, created_at: '2026-12-21T00:00:00Z' }, 'zh');
  assert.equal(training.badges[0].tone, 'warn');
  assert.equal(training.summary, '刪除課程');

  const org = normalizeOrganizationAuditRow(
    { id: 5, organization_name: '甲仲介', actor_name: '阿明', summary: '新增', summary_en: 'Created', created_at: '2026-12-21T00:00:00Z' }, 'en', 'agency');
  assert.deepEqual([org.title, org.actor, org.summary], ['甲仲介', '阿明', 'Created']);

  const adminRow = normalizeAdminAuditRow(
    { id: 6, summary: '停用會員', action: 'update', actor_email: 'a@example.com', before_data: null, after_data: null, details_data: { x: 1 }, created_at: '2026-12-21T00:00:00Z' });
  assert.equal(adminRow.summary, '停用會員');
  assert.equal(adminRow.meta, 'update · a@example.com');
  assert.deepEqual(adminRow.changes.details, { x: 1 });

  // 非管理員的案件歷程沒有 actor_email（後端剝除），不顯示空白的「操作者」。
  const caseRow = normalizeCaseActivityRow(
    { id: 7, action: '文件審核', case_number: 'C-1', detail: '核准護照', created_at: '2026-12-21T00:00:00Z' }, 'zh', t);
  assert.equal(caseRow.title, '文件審核 · C-1');
  assert.equal(caseRow.meta, '核准護照');
});

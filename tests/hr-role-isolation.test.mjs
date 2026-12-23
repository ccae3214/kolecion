// 角色隔離：GET /api/hr 對工作者、雇主、仲介回傳的資料，只能是他們各自能看的列。
// 這裡執行 route.js 裡真正的 GET 處理程式（不另外複製過濾邏輯），只把資料庫、登入與外部模組換成測試替身。
// 假資料裡「別人」的 email／備註都帶 -private，只要出現在非管理者的回應就會失敗。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRAINING_EVIDENCE_SQL } from '../src/lib/hr-training-evidence.js';
import { deriveTrainingStatus, taipeiToday } from '../src/lib/hr-training-auto-status.js';
import { caseTaiwanAgencySql } from '../src/lib/hr-case-agency.js';
import { hrReadScope } from '../src/lib/hr-read-scope.js';
import { canReviewWorkerRequests } from '../src/lib/hr-agency-worker-requests.js';
import { canReviewEmployerRequests, pendingEmployerRequests } from '../src/lib/hr-employer-request-review.js';
import { visibleSteps } from '../src/lib/hr-case-flow.js';
import { applyAutoToCaseSteps } from '../src/lib/hr-worker-progress-auto.js';
import { centerScopeSql, missingDocumentsSql } from '../src/lib/hr-tc-eligibility.js';
import { trainingCenterIdOf } from '../src/lib/hr-training-center-scope.js';
import { picklistWorker, workerViewCase, workerViewEmployer } from '../src/lib/hr-payload-whitelist.js';
import { createHash } from 'node:crypto';
import { parseHrView, pageMeta, etagMatches, SUBMISSIONS_PER_REQUIREMENT, ACTIVITY_CORE_LIMIT, DONE_TASKS_PER_CASE } from '../src/lib/hr-payload-split.js';
import { caseStepsProjectionSql } from '../src/lib/hr-step-source.js';
import { withMatchRecommendation } from '../src/lib/hr-match-recommend.js';
import { loadWorkerTrainingCourses } from '../src/lib/hr-worker-training-courses.js';
import { logError, errorEnvelope, createDegradedTracker } from '../src/lib/hr-error.js';
import { roleName as hrRoleName } from '../src/lib/hr-roles.js';
import { isLagging, lastLearningActivitySql, LAGGING_DAYS } from '../src/lib/hr-learning-activity.js';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const source = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
const start = source.indexOf('// ETag / 304');
const end = source.indexOf('// All record/member updates below', start);
assert.ok(start > 0 && end > start, '找不到 GET 處理程式，請更新這個測試的擷取範圍');
const getSource = source.slice(start, end).replace('export async function GET(request)', 'async function GET(request)');

const DATA = {
  employers: [
    { id: 1, name: 'Employer One', email: 'employer1@example.test', agency_id: 10, status: 'active', employer_profile: { age: 50 } },
    { id: 2, name: 'Employer Two', email: 'employer2-private@example.test', agency_id: 11, status: 'active', employer_profile: { age: 61 } },
  ],
  workers: [
    { id: 1, name: 'Worker One', email: 'worker1@example.test', agency_id: 20, status: 'active', resume_profile: {} },
    { id: 2, name: 'Worker Two', email: 'worker2-private@example.test', agency_id: 21, status: 'active', resume_profile: {} },
  ],
  cases: [
    { id: 1, case_number: 'C-1', worker_id: 1, employer_id: 1, employer_agency_id: 10, case_taiwan_agency_id: 10, worker_agency_id: 20, status: 'open' },
    { id: 2, case_number: 'C-2', worker_id: 2, employer_id: 2, employer_agency_id: 11, case_taiwan_agency_id: 11, worker_agency_id: 21, status: 'open' },
  ],
  tasks: [
    { id: 1, case_id: 1, title: 'task 1', status: 'open', notes: 'task-of-case-1' },
    { id: 2, case_id: 2, title: 'task 2', status: 'open', notes: 'task-of-case-2-private' },
  ],
  requirements: [
    { id: 1, worker_id: 1, name: 'PSA', status: 'approved' },
    { id: 2, worker_id: 2, name: 'PSA', status: 'approved' },
  ],
  submissions: [{ id: 1, worker_id: 1, filename: 'one.pdf' }, { id: 2, worker_id: 2, filename: 'two-private.pdf' }],
  activity: [
    { id: 1, case_id: 1, detail: 'activity-1', actor_email: 'staff@example.test' },
    { id: 2, case_id: 2, detail: 'activity-2-private', actor_email: 'staff-private@example.test' },
  ],
  agencies: [
    { id: 10, name: 'TW Agency A', agency_type: 'taiwan', active: true },
    { id: 11, name: 'TW Agency B', agency_type: 'taiwan', active: true },
    { id: 20, name: 'PH Agency A', agency_type: 'philippines', active: true },
    { id: 21, name: 'PH Agency B', agency_type: 'philippines', active: true },
  ],
  members: [
    { id: 100, email: 'member-private@example.test', display_name: 'Someone Else', role: 'worker', worker_id: 2, agency_id: null },
    { id: 101, email: 'agency-staff-private@example.test', display_name: 'Staff B', role: 'agency', agency_id: 11 },
  ],
  steps: [{ id: 1, case_id: 1, step_key: 'passport' }, { id: 2, case_id: 2, step_key: 'passport-private' }],
};

const ROUTES = [
  [/FROM hr_employers e WHERE NOT EXISTS/, () => DATA.employers],
  [/FROM hr_workers w WHERE NOT EXISTS/, () => DATA.workers],
  [/FROM hr_cases c JOIN hr_employers e/, () => DATA.cases],
  [/FROM hr_case_tasks t/, () => DATA.tasks],
  [/FROM hr_worker_documents r JOIN hr_workers w/, () => DATA.requirements],
  [/FROM hr_document_submissions s/, () => DATA.submissions],
  [/FROM hr_case_activity a/, () => DATA.activity],
  [/^SELECT \* FROM hr_agencies/, () => DATA.agencies],
  [/FROM hr_members m LEFT JOIN hr_agencies a ON a\.id=m\.agency_id/, () => DATA.members],
  [/FROM hr_application_steps/, () => DATA.steps],
  [/FROM hr_job_orders o/, () => []],
  [/FROM hr_job_order_agencies oa/, () => []],
  [/FROM hr_job_order_routes r/, () => []],
  [/c\.proposed_by IS NULL/, () => []],
  [/WHERE m\.role='agency' AND/, () => []],
  [/FROM hr_case_certifications k/, () => []],
  [/SELECT DISTINCT worker_id FROM hr_cases/, () => [...new Set(DATA.cases.map(row => row.worker_id))].map(worker_id => ({ worker_id }))],
  [/FROM hr_tc_enrollments/, () => []],
  [/FROM hr_case_acknowledgments/, () => []],
  [/FROM hr_workers w LEFT JOIN hr_agencies a ON a\.id=w\.agency_id LEFT JOIN hr_worker_health_training/, () => []],
  // 第 15 項媒合分數聚合：回每位工作者的文件統計，讓 withMatchRecommendation 真的跑到
  [/AS doc_total/, () => DATA.workers.map(w => ({ id: w.id, doc_total: 0, doc_approved: 0, doc_returned: 0, training_status: null }))],
  // 工作者首頁面試常駐卡（盲點 7 後降級會現形，替身要代表健康 DB）
  [/FROM hr_job_order_candidates cand/, () => []],
  [/FROM hr_inbox_notifications/, () => []],
];

async function callGet(principal, user = { email: 'viewer@example.test' }, sqlLog = []) {
  const doubles = {
    NextResponse: class { constructor(text, init = {}) { this.status = init.status || 200; this.body = text ? JSON.parse(text) : null; this.headers = init.headers; }
      static json(body, init = {}) { return { status: init.status || 200, body }; } },
    createHash, hrRoleName, isLagging, lastLearningActivitySql, LAGGING_DAYS, withMatchRecommendation, parseHrView, pageMeta, etagMatches, SUBMISSIONS_PER_REQUIREMENT, ACTIVITY_CORE_LIMIT, DONE_TASKS_PER_CASE,
    auth: async () => ({ user }),
    getHrPrincipal: async () => principal,
    isHrRootAdminSession: () => false,
    getAdminEmails: () => [],
    getAdminLineUserIds: () => [],
    ensureSchema: async () => {},
    ensureTrainingCenterSchema: async () => {}, loadWorkerTrainingCourses, logError, errorEnvelope, createDegradedTracker,
    ensureCaseFeeSchema: async () => {}, listMyCaseFees: async () => ({ status: 200, body: { fees: [], payments: [] } }),
    ensureAgencyProfileSchema: async () => {}, readAgencyProfile: async () => null, agencyProfileMissing: () => null,
    canReviewWorkerRequests, countPendingWorkerRequests: async () => 0,
    deriveTrainingStatus, taipeiToday, TRAINING_EVIDENCE_SQL, caseTaiwanAgencySql, caseStepsProjectionSql, canReviewEmployerRequests, pendingEmployerRequests, hrReadScope, visibleSteps, applyAutoToCaseSteps, centerScopeSql, missingDocumentsSql, trainingCenterIdOf, picklistWorker, workerViewCase, workerViewEmployer,
    certifiedPhilippinesAgencyIds: async () => new Set([20]),
    entryGateClosedSql: () => 'FALSE',
    reminderKindsForRole: () => null,
    collectExpiryReminders: async () => [],
    // OCR 預檢的角色過濾另有測試（hr-document-precheck-store.test.mjs）；這裡原樣通過
    attachDocumentChecks: async (_db, { submissions, requirements }) => ({ submissions, requirements }),
    pool: {},
    query: async sql => {
      sqlLog.push(String(sql));
      const route = ROUTES.find(([pattern]) => pattern.test(sql));
      if (!route) throw new Error(`測試替身沒有對應的查詢：${String(sql).slice(0, 80)}`);
      return structuredClone(route[1]());
    },
  };
  const scope = new Proxy({}, { has: (_, key) => key in doubles, get: (_, key) => doubles[key] });
  const run = new AsyncFunction('scope', `with (scope) { ${getSource}\n return GET({ url: 'http://localhost/api/hr', headers: { get: () => null } }); }`);
  const response = await run(scope);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  // 降級標記（盲點 7）：正常讀取 degraded 為空陣列，區塊失敗才有內容
  assert.deepEqual(response.body.degraded, []);
  return response.body;
}
const ids = rows => rows.map(row => Number(row.id)).sort();
const caseIdsOf = rows => rows.map(row => Number(row.case_id)).sort();
const assertNoPrivateData = body => assert.doesNotMatch(JSON.stringify(body), /-private/, '回應出現了別人的資料');

test('管理者看得到全部資料（確認假資料裡的「別人資料」真的存在於資料來源）', async () => {
  const body = await callGet({ role: 'admin', name: 'Admin' });
  assert.deepEqual(ids(body.workers), [1, 2]);
  assert.deepEqual(ids(body.cases), [1, 2]);
  assert.match(JSON.stringify(body), /-private/);
});

test('工作者只看得到自己的工作者資料、案件、文件、待辦與進度', async () => {
  const body = await callGet({ role: 'worker', worker_id: 1, name: 'Worker One' });
  assert.deepEqual(ids(body.workers), [1]);
  assert.deepEqual(ids(body.cases), [1]);
  assert.deepEqual(ids(body.employers), [1]);
  assert.deepEqual(body.requirements.map(row => Number(row.worker_id)), [1]);
  assert.deepEqual(body.submissions.map(row => Number(row.worker_id)), [1]);
  assert.deepEqual(caseIdsOf(body.tasks), [1]);
  assert.deepEqual(caseIdsOf(body.applicationSteps), [1]);
  // 第 14 項：activity 只有管理員畫面消費，非管理員主 payload 不下（per-view 另抓）。
  assert.deepEqual(body.activity, []);
  assert.deepEqual(body.members, []);
  assert.deepEqual(body.jobOrders, []);
  assert.deepEqual(ids(body.agencies), [20]);
  assertNoPrivateData(body);
});

test('工作者看不到雇主的年齡、性別與家庭成員資料', async () => {
  const body = await callGet({ role: 'worker', worker_id: 1, name: 'Worker One' });
  for (const employer of body.employers) assert.deepEqual(employer.employer_profile, {});
});

test('雇主只看得到自己的資料與自己案件裡的工作者', async () => {
  const body = await callGet({ role: 'employer', employer_id: 1, name: 'Employer One' });
  assert.deepEqual(ids(body.employers), [1]);
  assert.deepEqual(ids(body.cases), [1]);
  assert.deepEqual(ids(body.workers), [1]);
  assert.deepEqual(body.requirements.map(row => Number(row.worker_id)), [1]);
  assert.deepEqual(caseIdsOf(body.tasks), [1]);
  assert.deepEqual(body.members, []);
  assertNoPrivateData(body);
});

test('台灣仲介只看得到自己機構相關的雇主、工作者與案件', async () => {
  const body = await callGet({ role: 'agency', agency_id: 10, agency_type: 'taiwan', name: 'TW staff' });
  assert.deepEqual(ids(body.employers), [1]);
  assert.deepEqual(ids(body.cases), [1]);
  assert.deepEqual(ids(body.workers), [1]);
  assert.deepEqual(body.members, []);
  assertNoPrivateData(body);
});

test('雇主換仲介後：新台灣仲介看不到前仲介經手的案件，前仲介仍看得到', async () => {
  // 案件 2 的雇主目前屬於仲介 11，但案件是仲介 10 經手的需求單錄用建立的。
  const original = DATA.cases[1].case_taiwan_agency_id;
  DATA.cases[1].case_taiwan_agency_id = 10;
  try {
    const newAgency = await callGet({ role: 'agency', agency_id: 11, agency_type: 'taiwan', name: 'TW B' });
    assert.deepEqual(ids(newAgency.cases), []);
    assert.deepEqual(ids(newAgency.employers), [2]);
    const previousAgency = await callGet({ role: 'agency', agency_id: 10, agency_type: 'taiwan', name: 'TW A' });
    assert.deepEqual(ids(previousAgency.cases), [1, 2]);
  } finally {
    DATA.cases[1].case_taiwan_agency_id = original;
  }
});

test('菲律賓仲介只看得到自己機構的工作者與案件，且看不到雇主個人資料', async () => {
  const body = await callGet({ role: 'agency', agency_id: 20, agency_type: 'philippines', name: 'PH staff' });
  assert.deepEqual(ids(body.workers), [1]);
  assert.deepEqual(ids(body.cases), [1]);
  for (const employer of body.employers) assert.deepEqual(employer.employer_profile, {});
  assert.deepEqual(body.members, []);
  assertNoPrivateData(body);
});

test('訓練中心看不到工作者、雇主與案件的完整資料', async () => {
  const body = await callGet({ role: 'training_center', id: 200, name: 'Center' });
  assert.deepEqual(body.workers, []);
  assert.deepEqual(body.employers, []);
  assert.deepEqual(body.cases, []);
  assert.deepEqual(body.requirements, []);
  assertNoPrivateData(body);
});

// 假資料庫不會真的套用 WHERE，所以上面所有隔離測試驗證的是「JS 過濾仍然把關」；
// 這裡另外確認 SQL 真的依身分縮小範圍、並跳過用不到的表（效能修正：以前每次都讀全部資料表）。
test('GET 依身分在 SQL 縮小範圍，並跳過用不到的表', async () => {
  const worker = [];
  await callGet({ role: 'worker', worker_id: 1, name: 'Worker One' }, undefined, worker);
  const workerSql = worker.join('\n');
  assert.match(workerSql, /w\.id=1/);
  assert.match(workerSql, /r\.worker_id=1/);
  assert.doesNotMatch(workerSql, /FROM hr_job_orders o|FROM hr_job_order_agencies oa|FROM hr_job_order_routes r|c\.proposed_by IS NULL/, '工作者不需要需求單資料');
  assert.doesNotMatch(workerSql, /FROM hr_members m LEFT JOIN hr_agencies a ON a\.id=m\.agency_id/, '工作者不需要會員清單');

  const center = [];
  await callGet({ role: 'training_center', name: 'Center' }, undefined, center);
  assert.doesNotMatch(center.join('\n'), /FROM hr_cases c JOIN hr_employers e|FROM hr_worker_documents r|FROM hr_case_tasks t/, '訓練中心不讀案件與文件');

  const admin = [];
  await callGet({ role: 'admin', name: 'Admin' }, undefined, admin);
  assert.doesNotMatch(admin.join('\n'), /WHERE TRUE AND/, '管理者不縮小範圍');
  assert.match(admin.join('\n'), /FROM hr_members m LEFT JOIN hr_agencies a/, '管理者要讀會員清單');
});

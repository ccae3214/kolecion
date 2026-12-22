// 第四輪第 1、2、5 項回歸測試：聊天室存取口徑、代入工作區兩處必失敗、個資止血。
// 以行為驗證為主（注入假 query 跑 store／純函式），字串斷言只用在確認各入口共用同一口徑。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { caseRoomAgencySql, caseRoomMemberSql } from '../src/lib/hr-chat-room-access.js';
import { updateCaseStatus } from '../src/lib/hr-case-status-store.js';
import { canRecommendCandidate, recommendCandidate, recommendCandidateAgencyId } from '../src/lib/hr-recommend-candidate-store.js';
import { adminAgencyCases } from '../src/lib/hr-admin-agency-scope.js';
import { canDownloadWorkerDocuments, caseDocumentAccessOpen, documentAccessExpired, DOCUMENT_DOWNLOAD_GRACE_DAYS } from '../src/lib/hr-document-access.js';
import { workerDocumentsAccessError } from '../src/lib/hr-worker-documents-zip.js';
import { consentPdfFileName, consentPdfLines } from '../src/lib/hr-student-consent-pdf-client.js';
import { describeAdminOperation, adminActionParams } from '../src/lib/hr-admin-audit-core.js';
import { describeAgencyOperation } from '../src/lib/hr-agency-audit-core.js';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// ---- 第 1 項：進房／會員清單／推播／響鈴同一口徑 ----
test('案件房成員口徑共用：會員清單、推播、響鈴、私訊、房間列表都用同一片段', async () => {
  const memberSql = caseRoomMemberSql();
  assert.match(memberSql, /m\.agency_id=w\.agency_id/, '含工人所屬菲律賓仲介全體');
  assert.match(memberSql, /m\.agency_id=COALESCE\(\(SELECT ja\.taiwan_agency_id/, '含案件負責台灣仲介全體');
  assert.doesNotMatch(memberSql, /broker_member_id/, '不分是否負責業務');
  assert.doesNotMatch(memberSql, /m\.agency_id=e\.agency_id/, '雇主換仲介後新仲介不進前仲介案件房');
  assert.match(caseRoomAgencySql('$2'), /\$2=w\.agency_id/);
  const chat = await read('../src/app/api/hr/chat/route.js');
  const call = await read('../src/app/api/hr/call/route.js');
  assert.equal((chat.match(/caseRoomMemberSql\(\)/g) || []).length, 3, '推播收件人＋會員清單＋私訊對象');
  assert.match(chat, /caseRoomAgencySql\('\$2'\)/, '房間列表');
  assert.doesNotMatch(chat, /broker_member_id IS NULL OR ja\.broker_member_id/, '房間列表不再限負責業務');
  assert.match(call, /caseRoomMemberSql\(\)/, '來電響鈴對象');
});

// ---- 第 2 項：案件狀態下拉 ----
const caseRow = { id: 5, status: 'open', worker_agency_id: 20, case_taiwan_agency_id: 14, arrived: true };
function fakeCaseQuery(row = caseRow) {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT')) return row ? [row] : [];
    return [{ id: params[0] }];
  };
  return { query, calls };
}

test('case-status：管理員代入可改狀態，只改狀態並寫 closed_at', async () => {
  const { query, calls } = fakeCaseQuery();
  const result = await updateCaseStatus(query, { role: 'admin', id: 1 }, { id: 5, status: 'on_hold', agencyId: 14 });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, id: 5, caseStatus: 'on_hold' });
  const update = calls.find(call => call.sql.startsWith('UPDATE'));
  assert.deepEqual(update.params, [5, 'on_hold']);
  assert.match(update.sql, /closed_at=CASE WHEN \$2='closed'/);
  assert.doesNotMatch(update.sql, /notes=|expected_start_date=/, '不動備註與預計日期');
  // 代菲律賓仲介（工人所屬機構）也算與案件相關。
  assert.equal((await updateCaseStatus(fakeCaseQuery().query, { role: 'admin', id: 1 }, { id: 5, status: 'open', agencyId: 20 })).status, 200);
  // 代入無關機構：擋下，避免操作紀錄標錯代辦機構。
  const unrelated = await updateCaseStatus(fakeCaseQuery().query, { role: 'admin', id: 1 }, { id: 5, status: 'open', agencyId: 99 });
  assert.equal(unrelated.status, 403);
});

test('case-status：台灣仲介只能改自己負責的案件；未入境不能結案；其他角色擋下', async () => {
  const tw = { role: 'agency', id: 22, agency_id: 14, agency_type: 'taiwan' };
  assert.equal((await updateCaseStatus(fakeCaseQuery().query, tw, { id: 5, status: 'on_hold' })).status, 200);
  assert.equal((await updateCaseStatus(fakeCaseQuery().query, { ...tw, agency_id: 98 }, { id: 5, status: 'on_hold' })).status, 404, '別間台灣仲介找不到案件');
  assert.equal((await updateCaseStatus(fakeCaseQuery().query, tw, { id: 5, status: 'open', agencyId: 99 })).status, 403, '不能靠 agencyId 切換機構');
  const notArrived = fakeCaseQuery({ ...caseRow, arrived: false });
  const closed = await updateCaseStatus(notArrived.query, { role: 'admin', id: 1 }, { id: 5, status: 'closed', agencyId: 14 });
  assert.equal(closed.status, 409);
  assert.match(closed.body.error, /尚未入境/);
  assert.equal(notArrived.calls.some(call => call.sql.startsWith('UPDATE')), false, '擋下時不寫入');
  for (const principal of [
    { role: 'agency', id: 21, agency_id: 20, agency_type: 'philippines' },
    { role: 'worker', id: 7, worker_id: 12 },
    { role: 'employer', id: 8, employer_id: 13 },
  ]) assert.equal((await updateCaseStatus(fakeCaseQuery().query, principal, { id: 5, status: 'open' })).status, 403, principal.role);
  assert.equal((await updateCaseStatus(fakeCaseQuery().query, { role: 'admin', id: 1 }, { id: 5, status: 'bogus' })).status, 400);
  assert.equal((await updateCaseStatus(fakeCaseQuery(null).query, { role: 'admin', id: 1 }, { id: 5, status: 'open' })).status, 404);
});

test('case-status 與代指定都進操作紀錄並標明代辦機構', () => {
  assert.deepEqual(describeAdminOperation('PATCH', 'case-status', { status: 'closed' }, 'HR-1', null, null),
    { action: '更新', name: 'HR-1', phrase: '將案件 HR-1 的狀態變更為結案' });
  assert.deepEqual(describeAdminOperation('POST', 'job-order-candidate', {}, 'Maria Santos', null, { id: 9 }),
    { action: '指定', name: 'Maria Santos', phrase: '指定了工作者「Maria Santos」給雇主的工作需求' });
  const params = adminActionParams({
    principal: { id: 1, name: '管理員' }, session: { user: { email: 'a@example.test' } },
    action: '指定', type: 'job-order-candidate', id: 9, name: 'Maria Santos',
    phrase: '指定了工作者「Maria Santos」給雇主的工作需求',
    agency: { id: 20, name: '菲仲甲', type: 'philippines' },
  });
  assert.match(params[7], /代菲律賓仲介「菲仲甲」指定了工作者/);
  const agencyEntry = describeAgencyOperation({ method: 'PATCH', type: 'case-status', body: { status: 'on_hold' }, name: 'HR-1' });
  assert.equal(agencyEntry.action, 'update');
  assert.match(agencyEntry.zh, /狀態變更為暫停/);
});

// ---- 第 2 項：代菲律賓工作區指定工作者 ----
test('指定工作者：管理員代入可用（agencyId 指定代辦機構），菲仲本人不變', async () => {
  assert.equal(canRecommendCandidate({ role: 'admin' }), true);
  assert.equal(canRecommendCandidate({ role: 'agency', agency_type: 'philippines' }), true);
  assert.equal(canRecommendCandidate({ role: 'agency', agency_type: 'taiwan' }), false);
  assert.equal(recommendCandidateAgencyId({ role: 'admin' }, { agencyId: 20 }), 20);
  assert.equal(recommendCandidateAgencyId({ role: 'admin' }, {}), null, '管理員必須明確指定代辦機構');
  assert.equal(recommendCandidateAgencyId({ role: 'agency', agency_type: 'philippines', agency_id: 20 }, { agencyId: 99 }), 20, '仲介本人不能靠 agencyId 切換機構');

  const calls = [];
  // 先名額查詢（第 11 項）再 INSERT；mock 依 SQL 區分。
  const query = async (sql, params) => {
    if (/hired_count/.test(sql)) return [{ status: 'open', headcount: 2, order_id: 5, employer_id: 7, taiwan_agency_id: 14, worker_name: 'Maria', hired_count: 0 }];
    calls.push({ sql, params }); return [{ id: 9, route_id: params[0], worker_id: params[1] }];
  };
  const notices = [];
  const asAdmin = await recommendCandidate(query, { role: 'admin', id: 1 }, { routeId: 3, workerId: 12, notes: '代辦指定', agencyId: 20 }, { queueEventNotice: (...args) => notices.push(args) });
  assert.equal(asAdmin.status, 201);
  assert.deepEqual(calls[0].params, [3, 12, '代辦指定', 20, 1, calls[0].params[5]]);
  assert.match(calls[0].sql, /r\.philippines_agency_id=\$4 AND w\.agency_id=\$4/, 'route 與工人都要屬於代辦的菲律賓仲介');
  assert.match(calls[0].sql, /NOT EXISTS\(SELECT 1 FROM hr_cases c WHERE c\.worker_id=w\.id AND c\.status<>'closed'\)/, '回鍋工人（只有已結案案件）可再指定');
  assert.equal(notices[0][0], 'candidate_designated', '指定成功通知雇主＋台仲（第 7 項）');

  const asAgency = await recommendCandidate(query, { role: 'agency', id: 21, agency_id: 20, agency_type: 'philippines' }, { routeId: 3, workerId: 12, notes: '' });
  assert.equal(asAgency.status, 201);
  assert.equal(calls[1].params[3], 20);
  assert.equal(calls[1].params[4], 21, 'proposed_by 是指定者本人');

  const full = await recommendCandidate(async sql => (/hired_count/.test(sql)
    ? [{ status: 'open', headcount: 1, order_id: 5, employer_id: 7, taiwan_agency_id: 14, worker_name: 'Maria', hired_count: 1 }] : []),
  { role: 'admin', id: 1 }, { routeId: 3, workerId: 12, agencyId: 20 });
  assert.equal(full.status, 409, '額滿不再指定（第 11 項）');

  assert.equal((await recommendCandidate(query, { role: 'admin', id: 1 }, { routeId: 3, workerId: 12 })).status, 400, '管理員沒指定代辦機構擋下');
  assert.equal((await recommendCandidate(query, { role: 'agency', agency_type: 'taiwan', agency_id: 14 }, { routeId: 3, workerId: 12 })).status, 403);
  const rejected = await recommendCandidate(async () => [], { role: 'admin', id: 1 }, { routeId: 3, workerId: 12, agencyId: 20 });
  assert.equal(rejected.status, 403);
  assert.match(rejected.body.error, /沒有進行中案件/);
});

test('代入案件集合與仲介本人同一口徑（雇主換仲介不串案）', () => {
  const cases = [
    { id: 1, worker_id: 12, employer_id: 13, employer_agency_id: 99, case_taiwan_agency_id: 14 }, // 雇主已換到 99，案件仍歸 14
    { id: 2, worker_id: 15, employer_id: 16, employer_agency_id: 14, case_taiwan_agency_id: 14 },
    { id: 3, worker_id: 17, employer_id: 18, employer_agency_id: 99, case_taiwan_agency_id: 99 },
  ];
  const taiwan = adminAgencyCases(cases, { agencyId: 14, agencyType: 'taiwan', workerIds: new Set() });
  assert.deepEqual(taiwan.map(item => item.id), [1, 2], '代入前仲介看得到自己的案件、看不到別人的');
  const philippines = adminAgencyCases(cases, { agencyId: 20, agencyType: 'philippines', workerIds: new Set([12, 17]) });
  assert.deepEqual(philippines.map(item => item.id), [1, 3], '菲律賓仲介依所屬工作者');
});

// ---- 第 5 項：文件下載止血 ----
const NOW = new Date('2026-12-22T00:00:00Z');
const daysAgo = days => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
const worker = { id: 12, agency_id: 20 };
const openCase = { employer_id: 13, employer_agency_id: 14, case_taiwan_agency_id: 14, status: 'open', closed_at: null, updated_at: daysAgo(10) };
const closedRecent = { ...openCase, status: 'closed', closed_at: daysAgo(30) };
const closedOld = { ...openCase, status: 'closed', closed_at: daysAgo(DOCUMENT_DOWNLOAD_GRACE_DAYS + 1) };

test('文件下載：雇主與台灣仲介限進行中案件＋結案 90 天寬限', () => {
  assert.equal(DOCUMENT_DOWNLOAD_GRACE_DAYS, 90);
  assert.equal(caseDocumentAccessOpen(openCase, NOW), true);
  assert.equal(caseDocumentAccessOpen({ ...openCase, status: 'on_hold' }, NOW), true, '暫停仍是進行中');
  assert.equal(caseDocumentAccessOpen(closedRecent, NOW), true, '結案 30 天內可下載');
  assert.equal(caseDocumentAccessOpen({ ...openCase, status: 'closed', closed_at: daysAgo(90) }, NOW), true, '第 90 天仍在寬限內');
  assert.equal(caseDocumentAccessOpen(closedOld, NOW), false, '超過 90 天擋下');
  assert.equal(caseDocumentAccessOpen({ ...openCase, status: 'closed', closed_at: null, updated_at: daysAgo(200) }, NOW), false, '舊資料以 updated_at 起算');

  const employer = { role: 'employer', employer_id: 13 };
  const taiwan = { role: 'agency', agency_id: 14, agency_type: 'taiwan' };
  for (const principal of [employer, taiwan]) {
    assert.equal(canDownloadWorkerDocuments(principal, worker, [openCase], NOW), true, principal.role);
    assert.equal(canDownloadWorkerDocuments(principal, worker, [closedRecent], NOW), true, principal.role);
    assert.equal(canDownloadWorkerDocuments(principal, worker, [closedOld], NOW), false, `${principal.role} 寬限期後擋下`);
    assert.equal(documentAccessExpired(principal, worker, [closedOld], NOW), true);
    assert.equal(canDownloadWorkerDocuments(principal, worker, [closedOld, openCase], NOW), true, '有新進行中案件（回鍋）就可下載');
  }
  // 無關雇主／仲介從來就不能下載。
  assert.equal(canDownloadWorkerDocuments({ role: 'employer', employer_id: 99 }, worker, [openCase], NOW), false);
  assert.equal(canDownloadWorkerDocuments({ role: 'agency', agency_id: 99, agency_type: 'taiwan' }, worker, [openCase], NOW), false);
  assert.equal(documentAccessExpired({ role: 'employer', employer_id: 99 }, worker, [openCase], NOW), false);
});

test('文件下載：工人本人、所屬菲律賓仲介、管理員不受案件狀態限制（不擋正常流程）', () => {
  assert.equal(canDownloadWorkerDocuments({ role: 'worker', worker_id: 12 }, worker, [], NOW), true, '工人本人沒案件也可下載自己文件');
  assert.equal(canDownloadWorkerDocuments({ role: 'worker', worker_id: 12 }, worker, [closedOld], NOW), true);
  assert.equal(canDownloadWorkerDocuments({ role: 'worker', worker_id: 77 }, worker, [openCase], NOW), false, '別的工人不行');
  assert.equal(canDownloadWorkerDocuments({ role: 'agency', agency_id: 20, agency_type: 'philippines' }, worker, [], NOW), true, '菲仲建案前審文件不擋');
  assert.equal(canDownloadWorkerDocuments({ role: 'admin' }, worker, [closedOld], NOW), true);
  assert.equal(canDownloadWorkerDocuments({ role: 'training_center', id: 5 }, worker, [openCase], NOW), false);
});

test('文件包 zip：工人可下載自己的；雇主寬限期後擋下並說明', () => {
  assert.equal(workerDocumentsAccessError({ role: 'worker', worker_id: 12 }, worker, [], NOW), null, '工人本人沒建案也可打包');
  assert.equal(workerDocumentsAccessError({ role: 'worker', worker_id: 77 }, worker, [openCase], NOW)?.status, 403);
  assert.equal(workerDocumentsAccessError({ role: 'employer', employer_id: 13 }, worker, [closedRecent], NOW), null);
  const expired = workerDocumentsAccessError({ role: 'employer', employer_id: 13 }, worker, [closedOld], NOW);
  assert.equal(expired.status, 403);
  assert.match(expired.message, /90 天寬限期/);
  assert.equal(workerDocumentsAccessError({ role: 'agency', agency_id: 20, agency_type: 'philippines' }, worker, [], NOW)?.status, 409, '菲仲打包仍需已配對');
});

test('同意書 PDF 副本：內容含資料、條文、勾選與簽名欄', () => {
  const record = {
    form_code: 'KLC-CLT-001', form_version: '1.0', signature_name: 'Maria Santos', signed_at: '2026-12-01T02:00:00Z',
    data: {
      fullName: 'Maria Santos', passportNo: 'P1234567', gender: 'female', birthDate: '1995-03-02',
      mobile: '+63 912 345 6789', email: 'maria@example.com', address: 'Quezon City',
      emergencyName: 'Ana Santos', emergencyPhone: '+63 917 000 1111', courses: ['a1'],
    },
  };
  const text = consentPdfLines(record).map(line => line.text).join('\n');
  assert.match(text, /Maria Santos/);
  assert.match(text, /P1234567/);
  assert.match(text, /Student Declaration/);
  assert.match(text, /學員聲明/);
  assert.match(text, /我已閱讀並同意以上內容/);
  assert.match(text, /Signature \/ 簽名: Maria Santos/);
  assert.match(text, /Date \/ 日期: 2026-12-01/);
  assert.equal(consentPdfFileName(record), 'Student-Registration-and-Consent-Maria Santos-KLC-CLT-001.pdf');
});

test('回鍋工人：挑選／指定／清單都只排除進行中案件', async () => {
  for (const path of [
    '../src/app/api/hr/_post/job-orders.js',
    '../src/app/api/hr/order-assist/route.js',
    '../src/app/api/hr/workers/[id]/resume-photo/route.js',
  ]) {
    const source = await read(path);
    assert.doesNotMatch(source, /NOT EXISTS\(SELECT 1 FROM hr_cases \w+ WHERE \w+\.worker_id=(w|available)\.id\)/, path);
    assert.match(source, /status<>'closed'/, path);
  }
  const route = await read('../src/app/api/hr/route.js');
  assert.match(route, /SELECT DISTINCT worker_id FROM hr_cases WHERE status<>'closed'/, '雇主可挑清單');
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /item\.status !== 'closed'/, '指定清單');
});

test('新文案三語齊全', () => {
  for (const english of [
    'Worker designated on behalf of the Philippines agency.',
    'Download a PDF copy of the consent form',
    "This case was closed more than 90 days ago, so this worker's documents can no longer be downloaded. Contact a system administrator if you still need them.",
  ]) assert.ok(TL_DICTIONARY[english], `缺菲律賓語：${english}`);
});

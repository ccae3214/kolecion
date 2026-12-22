// 2026-12-02 正式站雇主案件流程模擬發現的問題回歸測試。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { interviewInputToIso, interviewIsoToInput, interviewTimeLabel, parseInterviewAt } from '../src/lib/hr-interview-time.js';
import { newCaseNumber, taipeiDateCompact } from '../src/lib/hr-case-number.js';
import { caseStageLabel } from '../src/lib/hr-case-stage-labels.js';
import { caseNextSteps } from '../src/lib/hr-agency-next-steps.js';
import { ORDER_FILTER_EN, translateInterviewTimePattern } from '../src/lib/hr-translations-order-filter.js';
import { workerDocumentGroup, workerNeedsUpload } from '../src/lib/hr-worker-stages.js';
import { workspaceTasks, agencySnapshot } from '../src/lib/hr-workflow.js';
import { CASE_DELETED_MARKER, WITHDRAWAL_MARKER, isHireCancelledByCaseDeletion, isWithdrawnRecommendation, recommendationStatus } from '../src/lib/hr-candidate-withdrawal.js';
import { caseTaiwanAgencyId, caseTaiwanAgencySql } from '../src/lib/hr-case-agency.js';
import { workerDocumentsAccessError } from '../src/lib/hr-worker-documents-zip.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const route = read('../src/app/api/hr/route.js');
const portal = read('../src/components/HrMemberPortal.jsx');

test('1. 面試時間：datetime-local 一律視為台灣時間，並擋掉不存在的日期', () => {
  assert.equal(interviewInputToIso('2027-01-05T14:00'), '2027-01-05T06:00:00.000Z');
  assert.equal(interviewInputToIso('2027-02-31T10:00'), null);
  assert.equal(interviewInputToIso('2027-01-05'), null);
  assert.equal(interviewInputToIso(''), null);
  assert.equal(interviewIsoToInput('2027-01-05T06:00:00.000Z'), '2027-01-05T14:00');
  assert.equal(interviewIsoToInput(null), '');
});

test('1. 面試時間：伺服器沒給可以（相容舊流程），給了就要合法', () => {
  assert.deepEqual(parseInterviewAt(undefined), { ok: true, value: null });
  assert.deepEqual(parseInterviewAt(''), { ok: true, value: null });
  assert.deepEqual(parseInterviewAt('2027-01-05T06:00:00.000Z'), { ok: true, value: '2027-01-05T06:00:00.000Z' });
  assert.equal(parseInterviewAt('not a date').ok, false);
  assert.equal(parseInterviewAt('1900-01-01T00:00:00Z').ok, false);
});

test('1. 面試時間：已安排／已錄用才顯示，並有英文', () => {
  const at = '2027-01-05T06:00:00.000Z';
  assert.equal(interviewTimeLabel({ status: 'scheduled', interview_at: at }), '面試時間：2027/01/05 14:00（台灣時間）');
  assert.equal(interviewTimeLabel({ status: 'passed', interview_at: at }), '面試時間：2027/01/05 14:00（台灣時間）');
  assert.equal(interviewTimeLabel({ status: 'proposed', interview_at: at }), '');
  assert.equal(interviewTimeLabel({ status: 'scheduled', interview_at: null }), '');
  assert.equal(translateInterviewTimePattern('面試時間：2027/01/05 14:00（台灣時間）'), 'Interview: 2027/01/05 14:00 (Taiwan time)');
  assert.equal(translateInterviewTimePattern('其他文字'), null);
});

test('1. 雇主安排面試要先選時間，送出 interviewAt；已安排時改顯示「更改面試時間」', () => {
  assert.match(portal, /type="datetime-local" required value=\{interviewDraft\.value\}/);
  assert.match(portal, /status:'scheduled',interviewAt\}/);
  assert.match(portal, /candidate\.status==='scheduled'\?'更改面試時間':'安排面試'/);
  assert.match(route, /parseInterviewAt\(status==='scheduled'\?body\.interviewAt:undefined\)/);
  assert.match(route, /COALESCE\(\$4::timestamptz,interview_at\)/);
});

test('2. 錄用時自動帶入「配工／雇主面試日期」（面試當天，沒有就錄用當天，台灣日期）', () => {
  assert.match(route, /INSERT INTO hr_worker_progress_steps\(worker_id,step_key,started_on,completed_on,note,detail,updated_by,updated_at\)\s+VALUES\(\$1,'match_date'/);
  assert.match(route, /COALESCE\(\(\$2::timestamptz AT TIME ZONE 'Asia\/Taipei'\)::date,\(NOW\(\) AT TIME ZONE 'Asia\/Taipei'\)::date\)/);
});

test('3. 案件階段顯示中文，不顯示 intake 代碼', () => {
  assert.equal(caseStageLabel('intake'), '需求受理');
  assert.equal(caseStageLabel('application'), 'OEC 與簽證');
  assert.equal(caseStageLabel('unknown'), 'unknown');
  assert.equal(caseStageLabel(null), '—');
  assert.ok(portal.includes('目前階段：{caseStageLabel(item.stage)}'));
  assert.ok(!portal.includes('目前階段：{item.stage}'));
});

test('4. 案件編號用台灣日期：UTC 12/01 19:42 已是台灣 12/02', () => {
  const now = new Date('2026-12-01T19:42:20Z');
  assert.equal(taipeiDateCompact(now), '20261202');
  assert.equal(newCaseNumber(now, () => 'abcdef12-0000'), 'HR-20261202-ABCDEF');
  assert.ok(!route.includes("new Date().toISOString().slice(0,10).replaceAll('-','')"));
  assert.ok(!read('../src/app/api/hr/_post/cases.js').includes("new Date().toISOString().slice(0,10)"));
});

test('5. 英文介面：React 改既有文字時也要翻譯；補上缺的字串與「1 position」', () => {
  const translations = read('../src/lib/hr-translations.jsx');
  assert.match(translations, /observer\.observe\(root, \{ subtree: true, childList: true, characterData: true \}\)/);
  assert.match(translations, /record\.type === 'characterData'\) pending\.add\(record\.target\)/);
  assert.ok(translations.includes('translateInterviewTimePattern(trimmed)'));
  assert.ok(translations.includes("orderMatch[2].split(' · ').map(part=>translateHrText(part,'en'))"));
  for (const text of ['進行中需求依目前分工處理；已額滿或取消只保留紀錄。', '面試時間（台灣時間）', '確認安排', '更改面試時間', '錄用已取消（案件已刪除）']) {
    assert.ok(ORDER_FILTER_EN[text], `缺少英文：${text}`);
  }
  // 需求標題要是同一個文字節點，翻譯器才能用整句規則翻成「1 position」，不會把「人」單獨翻成 workers。
  const tabs = read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.ok(tabs.includes('<strong>{`需求 #${order.id} · ${order.employer_name} · ${order.job_type} · ${order.headcount} 人`}</strong>'));
  assert.ok(!tabs.includes('<strong>需求 #{order.id} · {order.employer_name}'));
});

test('6. 案件剛建立時，菲律賓仲介的提示是開始備文件，不是回覆可指定的工作者', () => {
  assert.deepEqual(caseNextSteps([], 'philippines').actions, [{ id: 'start_docs', with: ['taiwan'] }]);
  assert.deepEqual(caseNextSteps([], 'taiwan').actions, [{ id: 'confirm_eta', with: ['philippines'] }]);
});

test('7. 工作者待上傳數字：首頁、工作起點、文件頁用同一個規則（選填文件不算）', () => {
  const requirements = [
    { id: 1, required: true, applicable: true, status: 'missing' },
    { id: 2, required: false, applicable: true, status: 'missing' },
    { id: 3, required: true, applicable: true, status: 'returned' },
    { id: 4, required: true, applicable: false, status: 'missing' },
    { id: 5, required: true, applicable: true, status: 'approved' },
  ];
  assert.deepEqual(requirements.filter(workerNeedsUpload).map(row => row.id), [1, 3]);
  assert.equal(workspaceTasks({ role: 'worker', requirements }).count, 2);
  assert.deepEqual(requirements.map(workerDocumentGroup), ['missing', 'optional', 'returned', 'na', 'approved']);
  assert.equal(workerNeedsUpload(null), false);
  assert.ok(portal.includes('const needsCorrection=requirements.filter(workerNeedsUpload);'));
});

test('8. 刪除錄用建立的案件：候選改為「錄用已取消」，需求單人數不足時重新開放', () => {
  const cancelled = { status: 'rejected', notes: `由雇主直接挑選${CASE_DELETED_MARKER}管理者刪除案件，錄用取消` };
  assert.equal(isHireCancelledByCaseDeletion(cancelled), true);
  assert.equal(isWithdrawnRecommendation(cancelled), false);
  assert.equal(recommendationStatus(cancelled), '錄用已取消（案件已刪除）');
  assert.equal(recommendationStatus({ status: 'rejected', notes: `x${WITHDRAWAL_MARKER}y` }), '已撤回指定');
  assert.equal(recommendationStatus({ status: 'rejected', notes: '' }), '未錄用');
  assert.match(route, /status=CASE WHEN status='passed' THEN 'rejected' ELSE status END/);
  assert.match(route, /UPDATE hr_job_orders o SET status='open',updated_at=NOW\(\)\s+WHERE o\.status='filled'/);
});

test('9. 案件的台灣仲介以派單仲介為準，雇主換仲介後新仲介看不到前仲介的案件', () => {
  const sql = caseTaiwanAgencySql();
  assert.match(sql, /^COALESCE\(\(SELECT ja\.taiwan_agency_id FROM hr_job_order_candidates jc .* WHERE jc\.case_id=c\.id ORDER BY jc\.id LIMIT 1\),e\.agency_id\)$/);
  assert.throws(() => caseTaiwanAgencySql('c; DROP TABLE x', 'e'));
  assert.equal(caseTaiwanAgencyId({ case_taiwan_agency_id: 3, employer_agency_id: 9 }), 3);
  assert.equal(caseTaiwanAgencyId({ employer_agency_id: 9 }), 9);
  // 列表、辦件步驟、案件狀態、文件下載都改用同一規則，不再有「e.agency_id=$n OR 派單仲介」的寬鬆條件。
  assert.ok(route.includes('${caseTaiwanAgencySql()} AS case_taiwan_agency_id'));
  assert.ok(route.includes("principal.agency_type === 'taiwan' && Number(item.case_taiwan_agency_id) === Number(principal.agency_id)"));
  assert.ok(!/e\.agency_id=\$\d+ OR EXISTS\(SELECT 1 FROM hr_job_order_candidates/.test(route));
  // 案件證照（例如 Caregiving NC2）的取證進度也一樣，不能用雇主目前所屬仲介判斷。
  const certification = route.slice(route.indexOf("if (body.type === 'certification')"), route.indexOf("if (body.type === 'application-step')"));
  // 第 14 項後案件證照改寫個人紀錄，授權查詢參數編號改變，判斷規則不變。
  assert.ok(certification.includes("$4::text='taiwan' AND ${caseTaiwanAgencySql()}=$3"));
  assert.ok(!certification.includes("e.agency_id=$3"));
  assert.ok(read('../src/app/api/hr/documents/[submissionId]/route.js').includes('canDownloadWorkerDocuments(principal, worker, cases)'));
  // 打包下載：舊仲介（3）可以，雇主目前的新仲介（9）不行。
  const cases = [{ employer_id: 11, employer_agency_id: 9, case_taiwan_agency_id: 3, status: 'open' }];
  assert.equal(workerDocumentsAccessError({ role: 'agency', agency_id: 3 }, { agency_id: 10 }, cases), null);
  assert.equal(workerDocumentsAccessError({ role: 'agency', agency_id: 9 }, { agency_id: 10 }, cases)?.status, 403);
  // 管理端機構總覽也一樣。
  const snap = agencySnapshot({ id: 9 }, { employers: [{ id: 11, agency_id: 9 }], cases: [{ id: 1, employer_id: 11, ...cases[0], worker_agency_id: 10 }] });
  assert.equal(snap.cases.length, 0);
});

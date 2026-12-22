// 第三輪改善第 6（費用防呆）、8（文件連續工作台）、9（進度多步＋衍生日期）項迴歸測試。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatMoney } from '../src/lib/hr-money.js';
import {
  assembleMonthlyFeeReport, buildMonthlyFeeCsv, filterMonthlyRowsUnpaid, formatFeeAmount,
  summarizeFees, summarizeMonthlyRows,
} from '../src/lib/hr-case-fees.js';
import {
  batchApproveCandidates, canBatchApprove, isPrecheckPassed, matchFileToRequirement, nextPendingIndex,
} from '../src/lib/hr-document-review-queue.js';
import { buildExpiryReminders, medicalRecheckDueOn } from '../src/lib/hr-expiry-reminders.js';
import { applyAutoStep, applyAutoToCaseSteps, deriveAutoSteps } from '../src/lib/hr-worker-progress-auto.js';
import { syncApprovalDateFromEmployer, syncApprovalDateFromOrder, syncApprovalDateFromWorker } from '../src/lib/hr-approval-date-sync.js';
import { batchStepEntries } from '../src/lib/hr-worker-progress.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 第 6 項：費用防呆 ----

test('金額格式統一：NT$6,000／₱20,000 一套共用函式', () => {
  assert.equal(formatMoney(6000, 'TWD'), 'NT$6,000');
  assert.equal(formatMoney(20000, 'PHP'), '₱20,000');
  assert.equal(formatFeeAmount(6000, 'certification_fee'), 'NT$6,000');
  assert.equal(formatFeeAmount(20000, 'chinese_training_fee'), '₱20,000');
});

test('金額格式：舊三套寫法（NT$ 空格／PHP 空格）不再出現在費用相關畫面', async () => {
  for (const path of [
    '../src/components/HrCaseFees.jsx', '../src/components/HrAgencyAuthProgress.jsx',
    '../src/components/HrAgencyRecords.jsx', '../src/components/HrEmployerOverview.jsx',
    '../src/lib/hr-candidate-deposit.js', '../src/lib/hr-case-fees.js',
  ]) {
    const source = await read(path);
    assert.doesNotMatch(source, /NT\$ \$\{|PHP '/, path);
    assert.match(source, /formatMoney|formatFeeAmount|formatDeposit/, path);
  }
});

test('byPayer 分攤分幣別：雇主 TWD、工人 PHP 不混加', () => {
  const summary = summarizeFees([
    { fee_type: 'certification_fee', payer: 'employer', amount: 6000, status: 'paid' },
    { fee_type: 'chinese_training_fee', payer: 'worker', amount: 20000, status: 'unpaid' },
    { fee_type: 'medical_first', payer: 'worker', amount: 4000, status: 'paid' },
    { fee_type: 'placement_fee', payer: 'worker', amount: 60000, status: 'unpaid', voided_at: '2026-01-01' },
  ]);
  assert.deepEqual(summary.byPayerCurrency.employer.TWD, { total: 6000, paid: 6000, outstanding: 0 });
  assert.deepEqual(summary.byPayerCurrency.worker.PHP, { total: 24000, paid: 4000, outstanding: 20000 });
  assert.equal(summary.byPayerCurrency.worker.TWD.total, 0);
});

test('月結 CSV 與統計跟隨篩選：只看未收只匯出未收案件', () => {
  const report = assembleMonthlyFeeReport({
    month: '2026-03',
    cases: [
      { id: 1, case_number: 'C1', worker_name: 'Ana', employer_name: 'E1', job_type: '家庭看護', hired_on: '2026-03-02' },
      { id: 2, case_number: 'C2', worker_name: 'Ben', employer_name: 'E2', job_type: '家庭看護', hired_on: '2026-03-03' },
    ],
    fees: [
      { id: 1, case_id: 1, fee_type: 'certification_fee', payer: 'employer', amount: 6000, status: 'paid', paid_on: '2026-03-05' },
      { id: 2, case_id: 2, fee_type: 'chinese_training_fee', payer: 'worker', amount: 20000, status: 'unpaid' },
    ],
  });
  const visible = filterMonthlyRowsUnpaid(report.rows);
  assert.equal(visible.length, 1);
  const csv = buildMonthlyFeeCsv({ ...report, rows: visible });
  assert.match(csv, /Ben/);
  assert.doesNotMatch(csv, /Ana/, 'CSV 不再默默匯出全月');
  const filteredSummary = summarizeMonthlyRows(visible);
  assert.equal(filteredSummary.hired, 1);
  assert.equal(filteredSummary.byCurrency.PHP.outstanding, 20000);
  assert.equal(filteredSummary.byCurrency.TWD.total, 0, '統計跟隨篩選，不再顯示全月數字');
  assert.equal(report.summary.byPayerCurrency.employer.TWD.paid, 6000);
});

test('費用確認與批次只套未收（畫面＋伺服器）', async () => {
  const fees = await read('../src/components/HrCaseFees.jsx');
  assert.match(fees, /hrConfirm\(t\.editAmountConfirm/, '改金額先確認');
  assert.match(fees, /batchPaidAllConfirm\(unpaidFees\.length, paidCount\(\)\)/, '全部標收確認寫明筆數與範圍');
  assert.match(fees, /batchPaidOnConfirm\(unpaidFees\.length, batchDate\)/, '批次收款日確認寫明筆數');
  assert.match(fees, /markPaidConfirm\(label, amount\)/, '單筆標收先確認');
  assert.match(fees, /ids: unpaidFees\.map\(fee => fee\.id\)/, '批次只送未收 id');
  assert.doesNotMatch(fees, /ids: activeFees\.map/, '不再把已收款一起送');
  assert.match(fees, /byPayerCurrency/, '顯示雇主／工人分攤');
  const store = await read('../src/lib/hr-case-fees-store.js');
  assert.match(store, /onlyUnpaid = status === 'paid' && Boolean\(paidOn\)/);
  assert.match(store, /status<>'paid'/, '伺服器端擋下覆寫已收款日');
  const monthly = await read('../src/components/HrCaseFeesMonthly.jsx');
  assert.match(monthly, /rows: visibleRows/, 'CSV 跟隨篩選');
  assert.match(monthly, /summarizeMonthlyRows\(visibleRows\)/, '統計跟隨篩選');
  assert.match(monthly, /byPayerCurrency/, '月結顯示分攤');
});

// ---- 第 8 項：文件連續工作台 ----

test('預檢通過判斷：done+pass 才算，warn/info/pending 不算', () => {
  assert.equal(isPrecheckPassed({ precheck_status: 'done', precheck_level: 'pass' }), true);
  assert.equal(isPrecheckPassed({ precheck: { status: 'done', level: 'pass' } }), true);
  assert.equal(isPrecheckPassed({ precheck_status: 'done', precheck_level: 'warn' }), false);
  assert.equal(isPrecheckPassed({ precheck_status: 'done', precheck_level: 'info' }), false);
  assert.equal(isPrecheckPassed({ precheck_status: 'running', precheck_level: null }), false);
  assert.equal(isPrecheckPassed({}), false);
  assert.equal(isPrecheckPassed(null), false);
});

test('批次核准資格：待審＋有最新版＋預檢通過', () => {
  const base = { applicable: true, status: 'submitted', latest_submission_id: 9, precheck_status: 'done', precheck_level: 'pass' };
  assert.equal(canBatchApprove(base), true);
  assert.equal(canBatchApprove({ ...base, status: 'approved' }), false);
  assert.equal(canBatchApprove({ ...base, latest_submission_id: null }), false);
  assert.equal(canBatchApprove({ ...base, precheck_level: 'warn' }), false);
  assert.equal(batchApproveCandidates([base, { ...base, id: 2, precheck_level: 'info' }]).length, 1);
});

test('預覽佇列下一份：跳過已審完的，沒有下一份回 -1', () => {
  const rows = new Map([[1, { status: 'approved' }], [2, { status: 'submitted' }], [3, { status: 'submitted' }]]);
  assert.equal(nextPendingIndex([1, 2, 3], 0, rows), 1);
  assert.equal(nextPendingIndex([1, 2, 3], 1, rows), 2);
  assert.equal(nextPendingIndex([1, 2, 3], 2, rows), -1);
  assert.equal(nextPendingIndex([], 0, rows), -1);
});

test('多檔上傳檔名對應文件項目', () => {
  const items = [
    { id: 1, name: '新護照', type_key: 'passport_new' },
    { id: 2, name: 'NBI（確認有效期限）', type_key: 'nbi_clearance' },
    { id: 3, name: 'PSA出生證明（附收據）', type_key: 'psa_birth' },
    { id: 4, name: '體檢 Medical', type_key: 'medical' },
  ];
  assert.equal(matchFileToRequirement('passport-ana.pdf', items).id, 1);
  assert.equal(matchFileToRequirement('NBI_clearance.jpg', items).id, 2);
  assert.equal(matchFileToRequirement('psa-birth-certificate.pdf', items).id, 3);
  assert.equal(matchFileToRequirement('medical-result.png', items).id, 4);
  assert.equal(matchFileToRequirement('random-scan.pdf', items), null);
  // 沒有 type_key 時用名稱關鍵字
  assert.equal(matchFileToRequirement('visa.pdf', [{ id: 5, name: '簽證 Visa' }]).id, 5);
});

test('文件工作台接線：預覽 modal 核准/退回/下一份、核准鈕 disabled、待補篩選、capture', async () => {
  const management = await read('../src/components/HrManagement.jsx');
  assert.match(management, /核准並看下一份/);
  assert.match(management, /advancePreview/);
  assert.match(management, /disabled=\{reviewingId!=null\}/, '核准鈕儲存中 disabled 防連點');
  assert.match(management, /HrDocumentBatchApprove/, '管理端批次核准');
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /\['needsUpload', '待補'\]/, '工作者待補合併篩選');
  assert.match(portal, /requirements\.some\(workerNeedsUpload\) \? 'needsUpload' : 'all'/, '有待補預設看待補');
  assert.match(portal, /capture="environment"/, '手機拍照 capture');
  assert.match(portal, /HrDocumentBatchUpload/, '工作者多檔上傳');
  assert.match(portal, /disabled=\{reviewSaving\}/, '菲仲核准鈕儲存中 disabled');
  const picker = await read('../src/components/HrFilePicker.jsx');
  assert.match(picker, /multiple=\{multiple\}/);
  assert.match(picker, /capture=\{capture\}/);
});

// ---- 第 9 項：進度多步＋衍生日期 ----

test('體檢過期日推算：手填優先，沒填用體檢日+3個月，入境前後提醒一致', () => {
  assert.equal(medicalRecheckDueOn({ medicalExpiryOn: '2026-05-01', medicalOn: '2026-01-15' }), '2026-05-01');
  assert.equal(medicalRecheckDueOn({ medicalExpiryOn: null, medicalOn: '2026-01-15' }), '2026-04-15');
  // 入境前：只填體檢日、沒填過期日，也要在到期前提醒（以前漏填就沒提醒）
  const before = buildExpiryReminders(
    { medicalOn: '2026-01-15', medicalExpiryOn: null, contractIssuedOn: null, arrived: false, medicalStatus: 'passed' },
    '2026-04-10',
  );
  assert.deepEqual(before.map(item => [item.kind, item.dueOn]), [['medical', '2026-04-15']]);
  const tooEarly = buildExpiryReminders(
    { medicalOn: '2026-01-15', medicalExpiryOn: null, contractIssuedOn: null, arrived: false, medicalStatus: 'passed' },
    '2026-03-01',
  );
  assert.equal(tooEarly.length, 0);
});

test('自動帶入：體檢過期推算與核准函發文日，手填優先', () => {
  const auto = deriveAutoSteps({ medicalOn: '2026-01-31', approvalDate: '2026-02-01' });
  assert.equal(auto.medical_expiry.completed_on, '2026-04-30', '月底加 3 個月取當月最後一天');
  assert.equal(auto.contract_issue.completed_on, '2026-02-01');
  const manual = applyAutoStep(
    { step_key: 'medical_expiry', started_on: '', completed_on: '2026-06-01' },
    auto.medical_expiry,
  );
  assert.equal(manual.completed_on, '2026-06-01', '手填過期日不被推算覆蓋');
  assert.equal(manual.auto_source, null);
  const filled = applyAutoStep({ step_key: 'medical_expiry', started_on: '', completed_on: '' }, auto.medical_expiry);
  assert.equal(filled.completed_on, '2026-04-30');
  assert.equal(filled.auto_source, 'medical_plus_3_months');
});

test('案件步驟自動帶入與進度頁一致', () => {
  const steps = applyAutoToCaseSteps({
    steps: [
      { case_id: 1, step_key: 'medical', started_on: null, completed_on: '2026-01-15' },
      { case_id: 1, step_key: 'medical_expiry', started_on: null, completed_on: null },
      { case_id: 1, step_key: 'contract_issue', started_on: null, completed_on: null },
      { case_id: 1, step_key: 'match_date', started_on: null, completed_on: null },
    ],
    cases: [{ id: 1, worker_id: 7, created_at: '2026-01-02T00:00:00+08:00' }],
    requirements: [],
    approvalDateByCase: new Map([[1, '2026-02-01']]),
  });
  const byKey = Object.fromEntries(steps.map(step => [step.step_key, step]));
  assert.equal(byKey.medical_expiry.completed_on, '2026-04-15');
  assert.equal(byKey.contract_issue.completed_on, '2026-02-01');
  assert.equal(byKey.match_date.completed_on, '2026-01-02');
});

test('多步套同一日期：單日期套完成日、雙日期保留開始日', () => {
  const entries = batchStepEntries([
    { step_key: 'medical', started_on: null, completed_on: null, note: '' },
    { step_key: 'visa', started_on: '2026-03-01', completed_on: null, note: 'x' },
  ], '2026-03-10');
  assert.deepEqual(entries.map(({ stepKey, startedOn, completedOn }) => ({ stepKey, startedOn, completedOn })), [
    { stepKey: 'medical', startedOn: '', completedOn: '2026-03-10' },
    { stepKey: 'visa', startedOn: '2026-03-01', completedOn: '2026-03-10' },
  ]);
});

// 假 DB：記錄 SQL 與參數，回傳預設列。
function fakeRun() {
  const calls = [];
  const run = async (sql, params) => {
    calls.push({ sql, params });
    if (/SELECT employer_id FROM hr_job_orders/.test(sql)) return [{ employer_id: 3 }];
    if (/SELECT DISTINCT employer_id FROM hr_cases/.test(sql)) return [{ employer_id: 3 }];
    if (/worker_id/.test(sql) && /^\s*SELECT/.test(sql)) return [{ worker_id: 7 }];
    return [];
  };
  return { run, calls };
}

test('核准函同步：從需求單同步到雇主文件與步驟', async () => {
  const { run, calls } = fakeRun();
  const ok = await syncApprovalDateFromOrder(run, { orderId: 5, date: '2026-02-01', actor: 'a@b.c' });
  assert.equal(ok, true);
  const sql = calls.map(call => call.sql).join('\n');
  assert.match(sql, /UPDATE hr_job_orders SET issue_date/);
  assert.match(sql, /UPDATE hr_employer_documents SET approval_date/);
  assert.match(sql, /INSERT INTO hr_worker_progress_steps/);
  assert.doesNotMatch(sql, /INSERT INTO hr_application_steps/, '案件層是投影，不再雙寫');
  assert.ok(calls.every(call => !call.params || call.params.includes('2026-02-01') || call.params.includes(5)));
});

test('核准函同步：從步驟同步回需求單與雇主文件；清空不連動', async () => {
  const { run, calls } = fakeRun();
  assert.equal(await syncApprovalDateFromWorker(run, { workerId: 7, date: '2026-02-01' }), true);
  assert.match(calls.map(call => call.sql).join('\n'), /UPDATE hr_job_orders SET issue_date/);
  const empty = fakeRun();
  assert.equal(await syncApprovalDateFromWorker(empty.run, { workerId: 7, date: '' }), false);
  assert.equal(empty.calls.length, 0, '清空某一處不連動刪其他處');
  assert.equal(await syncApprovalDateFromEmployer(empty.run, { employerId: 3, date: 'not-a-date' }), false);
});

test('進度批次 API 與共用欄位接線', async () => {
  const route = await read('../src/app/api/hr/route.js');
  assert.match(route, /body\.type === 'application-steps'/);
  assert.match(route, /canManageStep\(principal\.role, principal\.agency_type, stepKey\)/, '批次仍逐項檢查權限');
  assert.match(route, /applyAutoToCaseSteps/, '案件步驟自動帶入');
  assert.match(route, /syncApprovalDateFromWorker/, '步驟發函日同步');
  assert.match(route, /syncApprovalDateFromOrder/, '需求單發文日同步');
  const workerRoute = await read('../src/app/api/hr/agency-workers/[id]/route.js');
  assert.match(workerRoute, /body\.type === 'steps'/);
  const employerDocs = await read('../src/app/api/hr/employer-documents/route.js');
  assert.match(employerDocs, /syncApprovalDateFromEmployer/, '雇主文件核准日期同步');
  for (const path of ['../src/components/HrProcessRoutes.jsx', '../src/components/HrWorkerProgress.jsx', '../src/components/HrMemberPortal.jsx']) {
    assert.match(await read(path), /HrStepDateFields/, `${path} 用共用日期欄位`);
  }
  const fields = await read('../src/components/HrStepDateFields.jsx');
  assert.match(fields, /taipeiTodayText/, '今天快捷鈕');
  assert.match(fields, /SINGLE_DATE_STEPS/, '單日期清單單一來源');
  const modal = await read('../src/components/HrMemberPortal.jsx');
  assert.doesNotMatch(modal, /const singleDate=\['match_date'/, 'modal 不再有自己的單日期清單');
});

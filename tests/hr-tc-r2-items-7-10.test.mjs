import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  nudgeCooldown, laggingAutoPhase, tuitionAutoPhase, autoNudgeTooSoon, nudgeEffect,
  buildTodayTodos, classCertifiedProgress, bulkPaymentItemsOf, batchResultsOf,
} from '../src/lib/hr-tc-followup.js';
import { paymentFieldsOf, paymentReportFieldsOf, isPartiallyPaid } from '../src/lib/hr-tc-payment.js';
import { nudgeNoticeText, NUDGE_URL } from '../src/lib/hr-tc-nudge.js';
import { sendTcReminders } from '../src/lib/hr-tc-reminders-store.js';
import { notifyTcLaggingEscalation, notifyTcPaymentReported } from '../src/lib/hr-member-notices.js';
import { TC_AUDIT_TYPE_ZH, TC_AUDIT_TYPE_EN } from '../src/lib/hr-tc-audit-shared.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const NOW = new Date('2026-12-22T04:00:00Z');

// ---- 第 7 項：冷卻、分階、頻率上限、效果 ----
test('手動催冷卻：同人同 kind 24 小時內擋下，超過放行', () => {
  assert.equal(nudgeCooldown({ lastAt: null, now: NOW }).blocked, false);
  const recent = nudgeCooldown({ lastAt: '2026-12-21T20:00:00Z', now: NOW });
  assert.equal(recent.blocked, true);
  assert.equal(recent.retryAfterHours, 16);
  assert.equal(nudgeCooldown({ lastAt: '2026-12-20T04:00:00Z', now: NOW }).blocked, false);
});

test('落後自動催分階：7 天催學員、14 天加中心、21 天升級仲介且不再催學員', () => {
  assert.equal(laggingAutoPhase(6), null);
  assert.deepEqual(
    [laggingAutoPhase(7), laggingAutoPhase(14), laggingAutoPhase(30)].map(p => [p.phase, p.notifyStudent, p.notifyCenter, p.notifyAgency]),
    [['lagging-7d', true, false, false], ['lagging-14d', true, true, false], ['lagging-21d', false, true, true]]);
});

test('催繳排程：開課前 7/1 天、開課後、開課後 7 天各一階段', () => {
  assert.equal(tuitionAutoPhase(8), null);
  assert.equal(tuitionAutoPhase(7), 'tuition-7d-before');
  assert.equal(tuitionAutoPhase(2), 'tuition-7d-before');
  assert.equal(tuitionAutoPhase(1), 'tuition-1d-before');
  assert.equal(tuitionAutoPhase(0), 'tuition-1d-before');
  assert.equal(tuitionAutoPhase(-1), 'tuition-started');
  assert.equal(tuitionAutoPhase(-7), 'tuition-7d-after');
  assert.equal(tuitionAutoPhase(-30), 'tuition-7d-after');
});

test('自動催頻率上限：間隔未滿不自動催', () => {
  assert.equal(autoNudgeTooSoon({ kind: 'lagging', lastAt: '2026-12-20T04:00:00Z', now: NOW }), true);
  assert.equal(autoNudgeTooSoon({ kind: 'lagging', lastAt: '2026-12-10T04:00:00Z', now: NOW }), false);
  assert.equal(autoNudgeTooSoon({ kind: 'tuition', lastAt: '2026-12-21T04:00:00Z', now: NOW }), true);
  assert.equal(autoNudgeTooSoon({ kind: 'tuition', lastAt: null, now: NOW }), false);
});

test('催促效果：催後已學習／等待中／仍無活動／催 2 次無效需真人；沒送達不算', () => {
  assert.deepEqual(nudgeEffect({ deliveredCount: 0, lastDeliveredAt: null, now: NOW }), { state: null, needsHuman: false });
  assert.equal(nudgeEffect({ deliveredCount: 1, lastDeliveredAt: '2026-12-19T04:00:00Z', lastActivityAt: '2026-12-20T04:00:00Z', now: NOW }).state, 'studied-after');
  assert.equal(nudgeEffect({ deliveredCount: 1, lastDeliveredAt: '2026-12-21T20:00:00Z', lastActivityAt: null, now: NOW }).state, 'waiting');
  const once = nudgeEffect({ deliveredCount: 1, lastDeliveredAt: '2026-12-19T04:00:00Z', lastActivityAt: '2026-12-18T04:00:00Z', now: NOW });
  assert.deepEqual(once, { state: 'no-activity', needsHuman: false });
  const twice = nudgeEffect({ deliveredCount: 2, lastDeliveredAt: '2026-12-19T04:00:00Z', lastActivityAt: null, now: NOW });
  assert.deepEqual(twice, { state: 'no-activity', needsHuman: true });
});

test('催促文案帶個人進度與深連結；同意書／文件催促三語', () => {
  const row = { class_name: 'A1-1', center_name: '中心', units_done: 3, units_total: 23, days_to_end: 40 };
  assert.match(nudgeNoticeText('lagging', row, 'zh', '2026-12-22'), /已完成 3 \/ 23 個單元，距結訓還有 40 天/);
  assert.match(nudgeNoticeText('lagging', row, 'en', '2026-12-22'), /completed 3 of 23 units/);
  assert.match(nudgeNoticeText('lagging', row, 'tl', '2026-12-22'), /Natapos mo na ang 3 sa 23 yunit/);
  assert.equal(NUDGE_URL, '/hr/training');
  assert.match(nudgeNoticeText('consent', row, 'zh', '2026-12-22'), /簽署同意書不等於已報名/);
  assert.match(nudgeNoticeText('consent', row, 'en', '2026-12-22'), /does not mean you are enrolled/);
  assert.match(nudgeNoticeText('documents', { ...row, missing_documents: ['護照'] }, 'zh', '2026-12-22'), /尚缺：護照/);
  assert.match(nudgeNoticeText('tuition', { ...row, fee: 100, currency: 'PHP', training_start_date: '2026-12-25' }, 'zh', '2026-12-22'), /我已繳費/);
});

// ---- 第 8 項：去重待辦 ----
test('今天待辦去重：每人一列多標籤、逾期置頂、人數與標籤數分開', () => {
  const { people, peopleCount, tagCounts } = buildTodayTodos([
    { workerId: 1, name: 'Maria', enrollmentId: 11, classId: 1, className: 'A', tags: [{ kind: 'lagging' }, { kind: 'consent' }] },
    { workerId: 1, name: 'Maria', enrollmentId: 12, classId: 2, className: 'B', tags: [{ kind: 'unpaid', overdue: true }] },
    { workerId: 2, name: 'Jose', enrollmentId: 13, classId: 1, className: 'A', tags: [{ kind: 'lagging' }] },
    { workerId: 3, name: 'Ana', enrollmentId: 15, classId: 1, className: 'A', tags: [{ kind: 'payment-reported', overdue: true }] },
    { workerId: 4, name: 'NoTag', enrollmentId: 14, classId: 1, className: 'A', tags: [] },
  ]);
  assert.equal(peopleCount, 3);
  assert.equal(people[0].workerId, 3, '逾期且最優先（繳費回報待確認）置頂');
  const maria = people.find(person => person.workerId === 1);
  assert.equal(maria.tags.length, 3, '跨班別標籤合併一列');
  assert.equal(maria.tags[0].kind, 'unpaid', '逾期標籤在前');
  assert.ok(people.indexOf(maria) < people.findIndex(person => person.workerId === 2), '逾期者在非逾期者之前');
  assert.deepEqual(tagCounts, { lagging: 2, consent: 1, unpaid: 1, 'payment-reported': 1 });
});

test('班別取證進度 x/y：一人取證不讓全班變已取證', () => {
  assert.deepEqual(classCertifiedProgress({ enrolledWorkerIds: [1, 2, 3], obtainedWorkerIds: [1, 1, 99] }), { obtained: 1, total: 3 });
  assert.deepEqual(classCertifiedProgress({}), { obtained: 0, total: 0 });
});

// ---- 第 9 項：部分繳費與回報 ----
test('部分繳費：金額未滿課程費用記 partial，足額 paid，幣別不同不判定', () => {
  const course = { fee: 35000, currency: 'PHP' };
  const partial = paymentFieldsOf({ paid: true, amountPaid: 10000 }, course, '2026-12-22');
  assert.equal(partial.fields.payment_status, 'partial');
  assert.equal(partial.partial, true);
  assert.equal(isPartiallyPaid(partial.fields), true);
  assert.equal(paymentFieldsOf({ paid: true, amountPaid: 35000 }, course, '2026-12-22').fields.payment_status, 'paid');
  assert.equal(paymentFieldsOf({ paid: true, amountPaid: 100, currency: 'TWD' }, course, '2026-12-22').fields.payment_status, 'paid');
  assert.equal(paymentFieldsOf({ paid: true }, course, '2026-12-22').fields.payment_status, 'paid', '金額空白帶課程費用＝足額');
});

test('繳費回報輸入驗證', () => {
  assert.deepEqual(paymentReportFieldsOf({ amountPaid: '5000', method: 'gcash', note: ' 已轉 ' }).fields,
    { amount: 5000, method: 'gcash', note: '已轉' });
  assert.match(paymentReportFieldsOf({ amountPaid: 0 }).error, /金額/);
  assert.match(paymentReportFieldsOf({}).error, /金額/);
});

// ---- 第 10 項：批次輸入 ----
test('批次記收費輸入：去重、上限、格式錯誤', () => {
  assert.deepEqual(bulkPaymentItemsOf({ items: [{ enrollmentId: 1 }, { enrollmentId: '1' }, { enrollmentId: 2, amountPaid: 5 }] }).items.map(i => i.enrollmentId), [1, 2]);
  assert.match(bulkPaymentItemsOf({ items: [] }).error, /勾選/);
  assert.match(bulkPaymentItemsOf({ items: [{ enrollmentId: 'x' }] }).error, /格式/);
});

test('批次結果整表：全部通過＋改例外；不在名單整批拒絕', () => {
  const { entries } = batchResultsOf({ allPassed: true, results: [{ workerId: 2, result: 'failed' }, { workerId: 3, certificateNo: 'C-3' }] }, [1, 2, 3]);
  assert.deepEqual(entries.map(e => [e.workerId, e.result]), [[1, 'passed'], [2, 'failed'], [3, 'passed']]);
  assert.equal(entries[2].certificateNo, 'C-3');
  assert.match(batchResultsOf({ allPassed: true, results: [{ workerId: 99, result: 'passed' }] }, [1]).error, /整批未儲存/);
  const table = batchResultsOf({ results: [{ workerId: 1, result: 'passed' }] }, [1, 2]);
  assert.deepEqual(table.entries.map(e => e.workerId), [1], '非全部通過只存有送的列');
});

// ---- 第 7 項：自動催排程（fake run）----
function autoRun({ laggingRows = [], tuitionRows = [] }) {
  const claims = new Set();
  const nudges = [];
  const run = async (sql, params = []) => {
    if (/INSERT INTO hr_tc_reminder_log/.test(sql)) {
      const key = params.join('|');
      if (claims.has(key)) return [];
      claims.add(key);
      return [{ kind: params[0] }];
    }
    if (/DELETE FROM hr_tc_reminder_log/.test(sql)) { claims.delete(params.join('|')); return []; }
    if (/INSERT INTO hr_tc_nudges/.test(sql)) { nudges.push(params); return []; }
    if (/payment_status='paid'/.test(sql)) return laggingRows;
    if (/payment_status IN \('unpaid','partial'\)/.test(sql)) return tuitionRows;
    return [];
  };
  const studentNudges = [];
  const escalations = [];
  const deps = {
    run, today: '2026-12-22', ignoreWindow: true,
    notifyNudge: async args => { studentNudges.push(args); return 1; },
    notifyEscalation: async args => { escalations.push(args); return 2; },
    inbox: { create: async () => 1 },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async () => {},
  };
  return { deps, nudges, studentNudges, escalations };
}
const laggingRow = (overrides = {}) => ({
  enrollment_id: 11, worker_id: 5, worker_name: 'Maria', agency_id: 7, center_id: 1,
  class_name: 'A1-1', course_name: '中文 A1', center_name: '中心',
  start_on: '2026-12-01', end_on: '2027-02-01', units_total: 23, units_done: 3,
  last_activity_at: '2026-12-14T04:00:00Z', last_nudge_at: null, ...overrides,
});

test('自動催：落後 8 天催學員一次，claim 防重複；21 天升級仲介不催學員', async () => {
  const first = autoRun({ laggingRows: [laggingRow()] });
  assert.equal((await sendTcReminders(first.deps)).sent, 1);
  assert.equal(first.studentNudges[0].kind, 'lagging');
  assert.equal(first.studentNudges[0].row.units_done, 3, '文案帶個人進度');
  assert.equal(first.nudges.length, 1, '記錄 auto 催促與送達');
  assert.equal((await sendTcReminders(first.deps)).sent, 0, '同一階段不重催');

  const escalated = autoRun({ laggingRows: [laggingRow({ last_activity_at: '2026-11-30T04:00:00Z' })] });
  assert.equal((await sendTcReminders(escalated.deps)).sent, 2, '中心＋仲介');
  assert.equal(escalated.studentNudges.length, 0, '21 天不再催學員');
  assert.equal(escalated.escalations[0].escalateAgency, true);
  assert.equal(escalated.escalations[0].agencyId, 7);
});

test('自動催：課程完成、最近催過、未達 7 天都不催；催繳開課前階段與部分繳費剩餘金額', async () => {
  const done = autoRun({ laggingRows: [laggingRow({ units_done: 23 })] });
  assert.equal((await sendTcReminders(done.deps)).sent, 0);
  const cooled = autoRun({ laggingRows: [laggingRow({ last_nudge_at: new Date().toISOString() })] });
  assert.equal((await sendTcReminders(cooled.deps)).sent, 0, '頻率上限');
  const tuition = autoRun({ tuitionRows: [{
    enrollment_id: 21, worker_id: 6, payment_status: 'partial', amount_paid: 10000,
    center_id: 1, class_name: 'A1-1', course_name: '中文 A1', fee: 35000, currency: 'PHP',
    center_name: '中心', training_start_date: '2026-12-25', payment_instructions: '', last_nudge_at: null,
  }] });
  assert.equal((await sendTcReminders(tuition.deps)).sent, 1);
  assert.equal(tuition.studentNudges[0].row.fee, 25000, '部分繳費只催剩餘金額');
  assert.equal((await sendTcReminders(tuition.deps)).sent, 0, '同階段不重催');
});

test('升級／回報通知三語且收件人正確', async () => {
  const pushed = [];
  const deps = {
    run: async sql => {
      if (/role='agency'/.test(sql)) return [{ id: 91, role: 'agency', email: 'a@example.invalid' }];
      if (/role='training_center'/.test(sql)) return [{ id: 81, role: 'training_center', email: 'c@example.invalid' }];
      return [];
    },
    inbox: { create: async (memberId, kind, payload) => { pushed.push({ memberId, texts: payload.texts }); return 1; } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async () => {},
  };
  assert.equal(await notifyTcLaggingEscalation({ centerId: 1, agencyId: 7, workerName: 'Maria', className: 'A1', days: 21, escalateAgency: true }, deps), 2);
  assert.ok(pushed.some(item => /升級通知/.test(item.texts.zh)));
  assert.ok(pushed.some(item => /escalation/.test(item.texts.en)));
  assert.equal(await notifyTcPaymentReported({ centerId: 1, workerName: 'Maria', className: 'A1', amount: '₱5,000' }, deps), 1);
  assert.ok(pushed.some(item => /回報已繳費/.test(item.texts.zh)));
});

// ---- 接線與權限（source 檢查，與既有測試同一風格）----
test('後端接線：冷卻 409、批次整批拒絕、核准才開通、權限不放寬', async () => {
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /nudgeCooldown\(\{ lastAt: row\.last_nudge_at \}\)/);
  assert.match(route, /24 小時內已催促過/);
  assert.match(route, /resource === 'enrollment-payment-bulk'/);
  assert.match(route, /resource === 'batch-results'/);
  assert.match(route, /resource === 'completion-certificates-bulk'/);
  assert.match(route, /resource === 'payment-report-decision'/);
  assert.match(route, /for \(const row of rows\) scope\(ctx, row\.center_id\)/, '批次記收費逐筆驗中心範圍');
  const workerRoute = await read('../src/app/api/hr/training-requests/route.js');
  assert.match(workerRoute, /principal\?\.role === 'worker'/, '學員端只限工作者本人');
  assert.match(workerRoute, /WHERE e\.id=\$1 AND e\.worker_id=\$2/, '繳費回報只動自己的報名');
  assert.ok(!/payment_status='paid'/.test(workerRoute), '學員回報不自行開通');
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.match(learning, /course\.preview/, '部分繳費預覽');
  assert.match(learning, /vocabulary: ''/, '預覽不給詞彙內容');
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /hr_tc_enrollment_requests/);
  assert.match(schema, /payment_status IN \('unpaid','partial','paid'\)/);
  assert.equal(TC_AUDIT_TYPE_ZH['enrollment-request'], '報名意願');
  assert.equal(TC_AUDIT_TYPE_EN['payment-report'], 'Tuition payment report');
});

test('畫面接線：今日待辦、班級待辦、批次按鈕、學員繳費回報、同意書≠報名', async () => {
  const ui = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  for (const text of ['今日待辦', '班級待辦', '今日未點名', '批次記收費', '全部通過儲存', '整表儲存結果', '一鍵批次發證書', '核准繳費', '催後已學習', '需真人介入']) {
    assert.ok(ui.includes(text), `workspace missing: ${text}`);
  }
  const workerUi = await read('../src/components/HrWorkerTraining.jsx');
  for (const text of ['我已繳費', '預覽單元']) {
    assert.ok(workerUi.includes(text), `worker ui missing: ${text}`);
  }
  const consent = await read('../src/components/HrStudentConsent.jsx');
  assert.match(consent, /簽署同意書不等於已報名/);
  assert.match(consent, /does not mean you are enrolled/);
});

test('迴歸：學員報名／候補意願入口已移除，繳費回報與中心報名保留，舊意願表不刪', async () => {
  const [workerUi, workerRoute, centerRoute, workspace, notices, consent, schema] = await Promise.all([
    read('../src/components/HrWorkerTraining.jsx'),
    read('../src/app/api/hr/training-requests/route.js'),
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
    read('../src/lib/hr-member-notices.js'),
    read('../src/components/HrStudentConsent.jsx'),
    read('../src/lib/hr-training-center.js'),
  ]);
  // 意願入口消失：學員畫面、學員 API、中心待辦／審核、通知都不再有。
  for (const gone of ['我想報名', '我想候補', 'submitInterest', 'cancelInterest', 'loadInterest', 'enrollment-request', 'cancel-enrollment-request']) {
    assert.ok(!workerUi.includes(gone), `worker ui still has: ${gone}`);
    assert.ok(!workerRoute.includes(gone), `worker route still has: ${gone}`);
  }
  assert.ok(!/export async function GET/.test(workerRoute), '學員端不再提供可報名班別／意願清單 GET');
  assert.ok(!workerRoute.includes('hr_tc_enrollment_requests'), '學員 API 不再寫意願表');
  for (const gone of ['enrollment-request-decision', 'enrollmentRequests', 'decideEnrollmentRequest', 'notifyTcEnrollmentRequest']) {
    assert.ok(!centerRoute.includes(gone), `center route still has: ${gone}`);
    assert.ok(!workspace.includes(gone), `workspace still has: ${gone}`);
    assert.ok(!notices.includes(gone), `notices still has: ${gone}`);
  }
  assert.ok(!workspace.includes('報名意願待核准') && !workspace.includes('核准入班'), '中心今日待辦不再有意願審核');
  assert.ok(!consent.includes('表達報名意願') && !consent.includes('express enrollment interest'), '同意書不再指向意願入口');
  // 繳費回報仍在：學員送出、中心核准、通知中心。
  assert.ok(workerUi.includes('我已繳費') && workerUi.includes("action: 'payment-report'"), '學員繳費回報保留');
  assert.ok(workerRoute.includes("body?.action === 'payment-report'") && workerRoute.includes('notifyTcPaymentReported'), '繳費回報 API 與通知保留');
  assert.ok(centerRoute.includes("resource === 'payment-report-decision'"), '中心繳費回報核准保留');
  assert.ok(workspace.includes('核准繳費') && workspace.includes('繳費回報待確認'), '中心繳費回報待辦保留');
  // 中心幫學員報名保留（enrollment 資源），舊意願資料表保留不刪。
  assert.ok(centerRoute.includes('INSERT INTO hr_tc_enrollments'), '中心報名入班保留');
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS hr_tc_enrollment_requests'), '舊意願表保留');
});

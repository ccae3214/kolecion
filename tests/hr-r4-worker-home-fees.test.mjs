// 第四輪第 4、9、13 項：工人首頁補齊、下一步卡排序＋在台期限、費用可見與催收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { departureInfo, interviewCard, openCaseTasks, workerNextSteps, workerPostArrivalDeadlines } from '../src/lib/hr-worker-home.js';
import {
  assembleMyPayments, caseFeeDueMessage, feeDueState, feeReminderPhase, normalizeFeeInput, reconcileCaseAccounts,
} from '../src/lib/hr-case-fees.js';
import { listMyCaseFees, caseAccountReconciliation, sendDueCaseFeeReminders } from '../src/lib/hr-case-fees-store.js';
import { notifyTcAgencyAlert } from '../src/lib/hr-member-notices.js';
import { reminderKindsForRole, workerGetsReminder } from '../src/lib/hr-expiry-reminders-store.js';
import { buildInterviewPayload, inboxTargetUrl } from '../src/lib/hr-inbox.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ---- 第 4 項：預計出發日／面試常駐卡／待辦內容 ----
test('預計出發日：機票優先，其次預定入境，再案件預計開始；已入境顯示實際', () => {
  assert.deepEqual(departureInfo({ steps: [{ step_key: 'ticket', completed_on: '2027-01-10', note: 'BR271' }], caseRow: { expected_start_date: '2027-01-15' } }),
    { date: '2027-01-10', source: 'ticket', detail: 'BR271', arrived: false });
  assert.equal(departureInfo({ steps: [{ step_key: 'expected_entry', completed_on: '2027-01-12' }], caseRow: { expected_start_date: '2027-01-15' } }).source, 'expected_entry');
  assert.deepEqual(departureInfo({ steps: [], caseRow: { expected_start_date: '2027-01-15' } }),
    { date: '2027-01-15', source: 'case_expected_start', arrived: false });
  assert.equal(departureInfo({ steps: [{ step_key: 'actual_entry', completed_on: '2027-01-11' }, { step_key: 'ticket', completed_on: '2027-01-10' }] }).arrived, true);
  assert.equal(departureInfo({}).date, '');
});

test('面試常駐卡：優先最近的未來面試，沒有就顯示最近一場結果', () => {
  const now = new Date('2026-12-22T00:00:00Z');
  const card = interviewCard([
    { id: 1, status: 'rejected', interview_at: '2026-12-01T02:00:00Z' },
    { id: 2, status: 'scheduled', interview_at: '2026-12-25T02:00:00Z' },
    { id: 3, status: 'scheduled', interview_at: '2026-12-24T02:00:00Z' },
  ], now);
  assert.equal(card.id, 3);
  assert.equal(card.upcoming, true);
  const past = interviewCard([{ id: 1, status: 'passed', interview_at: '2026-12-01T02:00:00Z' }], now);
  assert.equal(past.upcoming, false);
  assert.equal(interviewCard([], now), null);
});

test('待辦清單與計數同一口徑：只列未完成、依期限排序', () => {
  const tasks = [
    { id: 2, case_id: 1, title: 'B', status: 'todo', due_date: '2027-01-02' },
    { id: 1, case_id: 1, title: 'A', status: 'done', due_date: '2026-12-01' },
    { id: 3, case_id: 1, title: 'C', status: 'in_progress', due_date: null },
  ];
  assert.deepEqual(openCaseTasks(tasks, 1).map(task => task.title), ['B', 'C']);
});

// ---- 第 9 項：下一步排序＋在台期限 ----
test('下一步卡依卡點排序：退回＞面試＞未繳費＞同意書＞落後＞待補', () => {
  const steps = workerNextSteps({
    requirements: [
      { name: '護照', status: 'missing', applicable: true, required: true },
      { name: '體檢表', status: 'returned', applicable: true, required: true },
    ],
    interviews: [{ id: 1, status: 'scheduled', interview_at: '2999-01-01T00:00:00Z' }],
    unpaidFeeCount: 2, trainingUnpaidCount: 1, consentPending: true, lagging: true,
  });
  assert.deepEqual(steps.map(step => step.key), ['returned', 'interview', 'unpaid', 'consent', 'lagging', 'missing']);
  assert.equal(steps.find(step => step.key === 'unpaid').count, 3);
  assert.deepEqual(workerNextSteps({}), []);
});

test('learningLagging 最近活動查 completed_at：hr_tc_unit_progress 沒有 updated_at 欄位', () => {
  const route = read('src/lib/hr-learning-activity.js');
  assert.match(route, /SELECT MAX\(p\.completed_at\) AS at FROM hr_tc_unit_progress/);
  assert.doesNotMatch(route, /SELECT MAX\(updated_at\) AS at FROM hr_tc_unit_progress/);
});

test('在台期限卡只列工人本人的（居留證／健檢／護照），不含仲介辦理事項', () => {
  const rows = workerPostArrivalDeadlines([
    { kind: 'entry_notification', dueOn: '2027-01-04', daysLeft: 1 },
    { kind: 'arc_expiry', dueOn: '2027-06-01', daysLeft: 100 },
    { kind: 'health_6', dueOn: '2027-07-01', daysLeft: 50 },
  ]);
  assert.deepEqual(rows.map(row => row.kind), ['health_6', 'arc_expiry']);
  // 畫面提醒與推播收件人都含工人本人
  assert.ok(reminderKindsForRole('worker').includes('arc_expiry'));
  assert.ok(reminderKindsForRole('worker').includes('health_6'));
  assert.equal(workerGetsReminder('arc_apply'), true);
  assert.equal(workerGetsReminder('entry_notification'), false);
  assert.equal(workerGetsReminder('contract'), false);
});

// ---- 第 4 項：全鏈延誤通知工人＋深連結 ----
test('期限全鏈延誤：工人本人也收到摘要，深連結回首頁', async () => {
  const pushed = [];
  const registry = new Map();
  const register = rows => { for (const row of rows || []) if (row?.id) registry.set(row.id, row); return rows; };
  const run = async (sql, params = []) => {
    if (/hr_tc_agency_alert_log/.test(sql) && /SELECT/.test(sql)) return [];
    if (/FROM hr_workers w/.test(sql)) return [{ id: 7, name: 'Maria', agency_id: 3, employer_id: 9, employer_name: '雇主' }];
    if (/worker_id=\$1/.test(sql)) return register([{ id: 70, line_user_id: 'U-worker', role: 'worker', email: null }]);
    if (/role='agency'/.test(sql)) return register([{ id: 30, line_user_id: 'U-ph', role: 'agency', email: null }]);
    if (/employer_id=\$1/.test(sql)) return register([{ id: 90, line_user_id: 'U-emp', role: 'employer', email: null }]);
    if (/training_center/.test(sql)) return register([{ id: 50, line_user_id: 'U-center', role: 'training_center', email: null }]);
    return [];
  };
  const deps = {
    run,
    inbox: { create: async (memberId, kind, payload) => {
      pushed.push({ memberId, payload });
      return pushed.length;
    } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async () => {},
  };
  const sent = await notifyTcAgencyAlert(
    { kind: 'deadline_chain', ref: 'enrollment:1:late:exam', workerId: 7, centerId: 5, className: 'A班', detail: '緩衝 -2 天' }, deps);
  assert.ok(sent >= 4);
  const workerNotice = pushed.find(item => item.memberId === 70);
  assert.ok(workerNotice, '工人本人要收到全鏈延誤通知');
  assert.match(workerNotice.payload.texts.zh, /來台時程提醒/);
  assert.match(workerNotice.payload.texts.en, /Arrival schedule/);
  assert.match(workerNotice.payload.texts.tl, /iskedyul ng pagdating/);
  assert.equal(workerNotice.payload.url, '/hr');
});

test('通知深連結：文件審核→文件頁、階段→程序頁、訓練→訓練頁、面試→首頁', () => {
  const notices = read('src/lib/hr-member-notices.js');
  assert.match(notices, /url: '\/hr\/documents'/);
  assert.match(notices, /url: '\/hr\/process'/);
  assert.match(notices, /url: '\/hr\/training'/);
  assert.equal(inboxTargetUrl({ payload: buildInterviewPayload({ interviewAt: '2026-12-25T02:00:00Z' }) }), '/hr');
});

test('正在看的聊天房標已讀：輪詢載入新訊息且可見時標記', () => {
  const chat = read('src/components/HrChat.jsx');
  assert.match(chat, /readMarkedRef/);
  assert.match(chat, /chatVisible\(\)/);
  assert.match(chat, /visibilitychange/);
});

test('工人步驟自動帶入：班別取 trainingCourses、核准函取未過濾候選只限自己案件', () => {
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /trainingCourses\.map\(item => \(\{ start: item\.training_start_date/);
  assert.match(route, /allCandidates[\s\S]{0,200}caseIds\.has\(Number\(candidate\.case_id\)\)/);
});

// ---- 第 13 項：費用到期／付款人檢視／彙整／對帳／催收 ----
test('費用到期狀態與輸入驗證', () => {
  assert.equal(normalizeFeeInput({ feeType: 'medical_first', amount: 4000, dueOn: '2027-01-10' }).value.dueOn, '2027-01-10');
  assert.equal(normalizeFeeInput({ feeType: 'medical_first', amount: 4000, dueOn: '2027-02-30' }).code, 'bad_date');
  assert.equal(normalizeFeeInput({ dueOn: '' }, { partial: true }).value.dueOn, null);
  const fee = { status: 'unpaid', due_on: '2027-01-10' };
  assert.equal(feeDueState(fee, '2027-01-01').state, 'scheduled');
  assert.equal(feeDueState(fee, '2027-01-05').state, 'due_soon');
  assert.equal(feeDueState(fee, '2027-01-11').state, 'overdue');
  assert.equal(feeReminderPhase({ ...fee, status: 'paid' }, '2027-01-11'), null);
  assert.match(caseFeeDueMessage('tl', { feeType: 'medical_first', amount: 4000, dueOn: '2027-01-10', daysLeft: -1 }), /lampas/);
});

test('我付過的費用彙整：案件費用＋訓練繳費＋訂金，依付款日排序', () => {
  const payments = assembleMyPayments({
    caseFees: [
      { fee_type: 'medical_first', amount: 4000, status: 'paid', paid_on: '2026-12-01', case_id: 1, case_number: 'C1' },
      { fee_type: 'placement_fee', amount: 60000, status: 'unpaid', case_id: 1 },
    ],
    trainingPayments: [{ payment_status: 'partial', amount_paid: 10000, payment_currency: 'PHP', paid_date: '2026-12-10', class_name: 'A班' }],
    deposits: [{ deposit_amount: 30000, deposit_paid_at: '2026-11-20', case_id: 1, case_number: 'C1' }],
  });
  assert.deepEqual(payments.map(row => row.source), ['training', 'case_fee', 'deposit']);
  assert.equal(payments[0].partial, true);
});

test('三帳對帳：分幣別合計，中文訓練費雙記只標記不合併', () => {
  const result = reconcileCaseAccounts({
    caseFees: [
      { fee_type: 'chinese_training_fee', amount: 20000, status: 'paid', paid_on: '2026-12-01' },
      { fee_type: 'certification_fee', amount: 6000, status: 'unpaid' },
    ],
    deposits: [{ deposit_amount: 30000, deposit_paid_at: '2026-11-20' }],
    trainingPayments: [{ payment_status: 'paid', amount_paid: 20000, payment_currency: 'PHP', paid_date: '2026-12-02' }],
  });
  assert.equal(result.possibleDoubleRecord, true);
  assert.equal(result.totals.PHP.paid, 40000); // 兩筆都計入顯示，不自動抵銷
  assert.equal(result.totals.TWD.paid, 30000);
  assert.equal(result.totals.TWD.outstanding, 6000);
});

test('費用只給系統管理員：工作者／雇主／仲介／訓練中心 mine 一律 403 且不查費用', async () => {
  let queried = 0;
  const db = { query: async () => { queried += 1; return { rows: [] }; } };
  for (const principal of [{ role: 'worker', worker_id: 7 }, { role: 'employer', employer_id: 9 }, { role: 'agency', agency_id: 1 }, { role: 'training_center', agency_id: 2 }]) {
    assert.equal((await listMyCaseFees(db, principal)).status, 403, principal.role);
  }
  assert.equal(queried, 0);
  assert.equal((await caseAccountReconciliation(db, { role: 'worker', worker_id: 7 }, 2)).status, 403);
  const hrRoute = read('src/app/api/hr/route.js');
  assert.doesNotMatch(hrRoute, /myFees, myPayments|listMyCaseFees\(pool/);
  assert.doesNotMatch(read('src/components/HrWorkerHomeCards.jsx'), /HrMyFeesCard|我的費用/);
  assert.doesNotMatch(read('src/components/HrMemberPortal.jsx'), /HrMyFeesCard/);
  assert.doesNotMatch(read('src/app/api/hr/case-fees/route.js'), /payerRead/);
});

test('到期提醒：只提醒系統管理員，不催收付款人，claim 後 0 送達會刪 log', async () => {
  const queries = [];
  const db = { query: async (sql, params = []) => {
    queries.push({ sql, params });
    if (/CREATE TABLE|ALTER TABLE|CREATE INDEX|DO \$\$|UPDATE hr_case_fees f/.test(sql)) return { rows: [] };
    if (/FROM hr_case_fees f JOIN hr_cases/.test(sql)) return { rows: [{
      id: 11, fee_type: 'medical_first', payer: 'worker', amount: 4000, status: 'unpaid',
      due_on: '2027-01-05', case_number: 'C1', worker_id: 7, employer_id: 9,
    }] };
    if (/INSERT INTO hr_case_fee_reminder_log/.test(sql)) return { rows: [{ fee_id: 11 }] };
    if (/FROM hr_members/.test(sql)) { assert.match(sql, /role='admin'/); return { rows: [{ id: 70, role: 'admin', email: null, line_user_id: null }] }; }
    return { rows: [] };
  } };
  const notified = [];
  const result = await sendDueCaseFeeReminders(db, {
    today: '2027-01-01',
    notify: async (recipients, build, options) => { notified.push({ recipients, text: build('zh'), options }); return 1; },
  });
  assert.equal(result.sent, 1);
  assert.equal(notified[0].recipients[0].id, 70);
  assert.match(notified[0].text, /體檢費/);
  assert.equal(notified[0].options.url, '/hr');
  // 未到期（>7 天）不催
  const early = await sendDueCaseFeeReminders(db, { today: '2026-12-01', notify: async () => 1 });
  assert.equal(early.sent, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { paymentFieldsOf, isPaid } from '../src/lib/hr-tc-payment.js';
import { TRAINING_CENTER_EN } from '../src/lib/hr-translations-training.js';
import { tcAuditSummaryEn, TC_AUDIT_TYPE_ZH, TC_AUDIT_TYPE_EN } from '../src/lib/hr-tc-audit-shared.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const route = await read('../src/app/api/hr/training-center/route.js');
const learning = await read('../src/app/api/hr/learning/route.js');
const schema = await read('../src/lib/hr-training-center.js');
const ui = await read('../src/components/HrTrainingCenterWorkspace.jsx');
const workerUi = await read('../src/components/HrWorkerTraining.jsx');
const course = { fee: 20000, currency: 'PHP' };

test('已收費：金額空白時帶入課程費用，日期空白時用今天', () => {
  const { fields } = paymentFieldsOf({ paid: true }, course, '2026-12-07');
  assert.deepEqual(fields, { payment_status: 'paid', amount_paid: 20000, payment_currency: 'PHP', paid_date: '2026-12-07', payment_method: 'cash', payment_note: '' });
});

test('已收費：可填實際金額、日期、方式與備註', () => {
  const { fields } = paymentFieldsOf({ paid: true, amountPaid: '15000.5', currency: 'TWD', paidDate: '2026-12-01', method: 'gcash', note: ' 分期第一筆 ' }, course, '2026-12-07');
  assert.equal(fields.amount_paid, 15000.5);
  assert.equal(fields.payment_currency, 'TWD');
  assert.equal(fields.paid_date, '2026-12-01');
  assert.equal(fields.payment_method, 'gcash');
  assert.equal(fields.payment_note, '分期第一筆');
});

test('已收費：金額或日期格式錯誤、沒有金額可用都拒絕', () => {
  assert.match(paymentFieldsOf({ paid: true, amountPaid: '-1' }, course, 'x').error, /金額/);
  assert.match(paymentFieldsOf({ paid: true, amountPaid: 'abc' }, course, 'x').error, /金額/);
  assert.match(paymentFieldsOf({ paid: true, paidDate: '2026-13-40' }, course, 'x').error, /日期/);
  assert.match(paymentFieldsOf({ paid: true }, { fee: null, currency: 'PHP' }, 'x').error, /金額/);
  assert.match(paymentFieldsOf({ paid: true, amountPaid: 0 }, { fee: null }, 'x').error, /金額/);
  assert.match(paymentFieldsOf({}, course, 'x').error, /已收費或未收費/);
});

test('改回未收費：清掉金額與日期', () => {
  const { fields } = paymentFieldsOf({ paid: false, amountPaid: 999 }, course, '2026-12-07');
  assert.deepEqual(fields, { payment_status: 'unpaid', amount_paid: null, payment_currency: 'PHP', paid_date: null, payment_method: '', payment_note: '' });
  assert.equal(isPaid({ payment_status: 'paid' }), true);
  assert.equal(isPaid({ payment_status: 'unpaid' }), false);
  assert.equal(isPaid(undefined), false);
});

test('資料表有收費欄位，新報名預設未收費', () => {
  assert.match(schema, /ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid'/);
  assert.match(schema, /CHECK \(payment_status IN \('unpaid','paid'\)\)/);
  assert.match(schema, /amount_paid NUMERIC\(12,2\)/);
});

test('第 4 項：訓練中心可記錄自己班級學員收費，跨中心 403、記操作紀錄', () => {
  assert.match(route, /if \(resource === 'enrollment-payment'\) return await updatePayment\(ctx, body\);/);
  assert.doesNotMatch(route, /只有系統管理者可以記錄學費收費/);
  assert.match(route, /scope\(ctx, row\.center_id\); \/\/ 訓練中心只能記錄自己班級的收費，跨中心 403/);
  assert.match(route, /resource: 'enrollment-payment'/);
});

test('學習 API：沒收費的工人不能讀課程內容也不能記進度與成績，並回 402 與原因', () => {
  // 第二輪第 9 項：部分繳費只開唯讀預覽（單元標題），寫入仍擋；未繳維持 402。
  assert.match(learning, /\['paid', 'partial'\]\.includes\(row\.payment_status\)/);
  assert.match(learning, /preview: row\.payment_status === 'partial'/);
  assert.match(learning, /fullAccessCourse/, '寫入路徑擋預覽者');
  assert.match(learning, /fail\(UNPAID_MESSAGE, 402\)/);
});

test('工人訓練頁：未收費不顯示「開始學習」，並有三語說明', () => {
  assert.match(workerUi, /course\.payment_status === 'paid' && <p><button/);
  assert.match(workerUi, /Tuition not received yet/);
  assert.match(workerUi, /Hindi pa natatanggap ang bayad/);
});

test('畫面：顯示收費狀態，管理者與訓練中心都看得到「收費紀錄」按鈕', () => {
  assert.doesNotMatch(ui, /\{!self && <button[^>]*paymentModal/);
  assert.match(ui, /<button type="button" className=\{styles\.smallButton\} disabled=\{saving\} onClick=\{\(\) => paymentModal\(item\)\}>收費紀錄<\/button>/);
  assert.match(ui, /isPaid\(item\) \? '已收費' : isPartiallyPaid\(item\)/);
});

test('新增的畫面文字與錯誤訊息都有英文翻譯', () => {
  for (const text of ['已收費', '未收費', '收費紀錄', '收費狀態', '已收費（可上課）', '未收費（不能上課）', '收到的金額', '收費日期', '收費方式', '現金', '銀行轉帳', '已記錄收費', '已改為未收費',
    '請選擇已收費或未收費。', '收到的金額必須是 0 以上的數字。', '請輸入收到的金額。', '收費日期格式不正確。', '找不到這筆報名。',
    '尚未收到學費，收到學費後才能開始上課。請聯絡訓練中心或 Kolecion。']) {
    assert.ok(TRAINING_CENTER_EN[text], `missing English translation: ${text}`);
  }
});

test('操作紀錄：學費收費有中英文類型與英文敘述', () => {
  assert.equal(TC_AUDIT_TYPE_ZH['enrollment-payment'], '學費收費');
  assert.equal(TC_AUDIT_TYPE_EN['enrollment-payment'], 'Tuition payment');
  const row = { actor_name: 'Admin', actor_kind: 'system_admin', action: 'update', target_type: 'enrollment-payment', target_name: 'Maria', detail: 'Class 1' };
  assert.equal(tcAuditSummaryEn(row), 'Admin (system administrator) updated the tuition payment record of worker "Maria" in class "Class 1"');
});

test('「報名工作者」按鈕放在班別欄，學員欄再寬也不會被擠出畫面', () => {
  // 表格的班別欄與手機卡片的按鈕列都使用同一顆按鈕。
  assert.match(ui, /const enrollButton = row => <button[^\n]*onClick=\{\(\) => enrollModal\(row\)\}>報名工作者<\/button>;/);
  assert.match(ui, /label: '班別', as: 'title', cell: row => [^\n]*\{enrollButton\(row\)\}/);
  assert.match(ui, /cardActions=\{row => <>\{enrollButton\(row\)\}/);
});

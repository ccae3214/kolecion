import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BILLING_ERRORS, BILLING_FEE_TYPES, BILLING_METHODS, BILLING_PAYERS, billingActor, canAccessAgency, formatInvoiceNumber, formatMoney, invoiceBalance, invoiceStatus,
  isInvoiceOverdue, isIsoDate, normalizeInvoiceInput, normalizePaymentInput, normalizeVoidInput, parseBillingAmount, summarizeInvoices,
} from '../src/lib/hr-billing.js';
import { createInvoice, ensureBillingSchema, listBilling, recordPayment, voidInvoice, voidPayment } from '../src/lib/hr-billing-store.js';
import { resetMigrationJobs } from '../src/lib/migrate-once.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('金額：1 到 10,000,000 的整數，允許千分位，其餘一律不合法', () => {
  assert.equal(parseBillingAmount('5000'), 5000);
  assert.equal(parseBillingAmount(' 12,500 '), 12500);
  assert.equal(parseBillingAmount(10000000), 10000000);
  for (const bad of ['', null, undefined, '0', '-1', '1.5', '10000001', 'abc', '1e3', '１２']) assert.equal(parseBillingAmount(bad), null, String(bad));
});

test('日期：嚴格的 YYYY-MM-DD，不存在的日期不合法', () => {
  assert.equal(isIsoDate('2026-12-06'), true);
  for (const bad of ['2026-02-30', '2026-13-01', '2026/12/06', '26-12-06', '', null]) assert.equal(isIsoDate(bad), false, String(bad));
});

test('金額與請款單編號顯示（編號的年月以台灣時間為準）', () => {
  assert.equal(formatMoney(12500), 'NT$ 12,500');
  assert.equal(formatInvoiceNumber(42, '2026-11-30T17:00:00Z'), 'INV-202612-00042');
  assert.equal(formatInvoiceNumber(7, 'not a date'), 'INV-000000-00007');
});

test('開立請款單：欄位檢查與清理', () => {
  const ok = normalizeInvoiceInput({ caseId: '12', payer: 'employer', feeType: 'service_fee', amount: '18,000', dueDate: '2026-12-31', description: '  第一期服務費 ' });
  assert.deepEqual(ok.value, { caseId: 12, payer: 'employer', feeType: 'service_fee', amount: 18000, description: '第一期服務費', dueDate: '2026-12-31' });
  assert.equal(normalizeInvoiceInput({ caseId: 1, payer: 'worker', feeType: 'other', amount: 100 }).value.dueDate, null);
  const base = { caseId: 1, payer: 'employer', feeType: 'service_fee', amount: 100 };
  assert.equal(normalizeInvoiceInput(null).error, 'bad_body');
  assert.equal(normalizeInvoiceInput({ ...base, caseId: 'x' }).error, 'bad_case');
  assert.equal(normalizeInvoiceInput({ ...base, caseId: 0 }).error, 'bad_case');
  assert.equal(normalizeInvoiceInput({ ...base, payer: 'agency' }).error, 'bad_payer');
  assert.equal(normalizeInvoiceInput({ ...base, feeType: 'bribe' }).error, 'bad_fee_type');
  assert.equal(normalizeInvoiceInput({ ...base, amount: '0' }).error, 'bad_amount');
  assert.equal(normalizeInvoiceInput({ ...base, dueDate: '2026-02-30' }).error, 'bad_date');
  assert.equal(normalizeInvoiceInput({ ...base, description: 'x'.repeat(201) }).error, 'description_long');
});

test('登記收款：收款日預設今天、不能晚於今天、方式預設轉帳', () => {
  const today = '2026-12-06';
  const ok = normalizePaymentInput({ invoiceId: 3, amount: '5,000' }, today);
  assert.deepEqual(ok.value, { invoiceId: 3, amount: 5000, paidOn: today, method: 'transfer', note: '' });
  assert.equal(normalizePaymentInput({ invoiceId: 3, amount: 1, paidOn: '2026-12-07' }, today).error, 'bad_date');
  assert.equal(normalizePaymentInput({ invoiceId: 3, amount: 1, paidOn: '2026-12-05', method: 'crypto' }, today).error, 'bad_method');
  assert.equal(normalizePaymentInput({ invoiceId: 'x', amount: 1 }, today).error, 'bad_invoice');
  assert.equal(normalizePaymentInput({ invoiceId: 3, amount: 0 }, today).error, 'bad_amount');
  assert.equal(normalizePaymentInput({ invoiceId: 3, amount: 1, note: 'n'.repeat(301) }, today).error, 'note_long');
});

test('作廢：一定要有原因', () => {
  assert.deepEqual(normalizeVoidInput({ invoiceId: 4, reason: ' 開錯 ' }, 'invoiceId', 'bad_invoice').value, { id: 4, reason: '開錯' });
  assert.equal(normalizeVoidInput({ invoiceId: 4, reason: '  ' }, 'invoiceId', 'bad_invoice').error, 'reason_required');
  assert.equal(normalizeVoidInput({ invoiceId: 'x', reason: 'a' }, 'invoiceId', 'bad_invoice').error, 'bad_invoice');
  assert.equal(normalizeVoidInput({ paymentId: 4, reason: 'a'.repeat(301) }, 'paymentId', 'bad_payment').error, 'reason_long');
});

test('狀態、餘額、逾期：作廢不算未收，收清才算已收清', () => {
  const today = '2026-12-06';
  const unpaid = { amount: 1000, paid_amount: 0, due_date: '2026-12-01' };
  assert.equal(invoiceStatus(unpaid), 'unpaid');
  assert.equal(invoiceStatus({ ...unpaid, paid_amount: 400 }), 'partial');
  assert.equal(invoiceStatus({ ...unpaid, paid_amount: 1000 }), 'paid');
  assert.equal(invoiceStatus({ ...unpaid, voided_at: '2026-12-02T00:00:00Z' }), 'void');
  assert.equal(invoiceBalance({ ...unpaid, paid_amount: 400 }), 600);
  assert.equal(invoiceBalance({ ...unpaid, voided_at: 'x' }), 0);
  assert.equal(isInvoiceOverdue(unpaid, today), true);
  assert.equal(isInvoiceOverdue({ ...unpaid, due_date: '2026-12-06' }, today), false, '到期當天還不算逾期');
  assert.equal(isInvoiceOverdue({ ...unpaid, paid_amount: 1000 }, today), false);
  assert.equal(isInvoiceOverdue({ ...unpaid, due_date: null }, today), false);
  assert.equal(isInvoiceOverdue({ ...unpaid, voided_at: 'x' }, today), false);
});

test('對帳摘要：作廢不計入，逾期只算還有餘額的', () => {
  const today = '2026-12-06';
  const summary = summarizeInvoices([
    { amount: 1000, paid_amount: 1000, due_date: '2026-11-01' },
    { amount: 2000, paid_amount: 500, due_date: '2026-12-01' },
    { amount: 3000, paid_amount: 0, due_date: '2027-01-01' },
    { amount: 9999, paid_amount: 0, due_date: '2026-01-01', voided_at: '2026-02-01T00:00:00Z' },
  ], today);
  assert.deepEqual(summary, { count: 3, invoiced: 6000, received: 1500, outstanding: 4500, overdueCount: 1, overdueAmount: 1500 });
  assert.deepEqual(summarizeInvoices([], today), { count: 0, invoiced: 0, received: 0, outstanding: 0, overdueCount: 0, overdueAmount: 0 });
});

test('權限：只有管理者與台灣仲介；菲律賓仲介、雇主、工作者、訓練中心都不行', () => {
  assert.deepEqual(billingActor({ role: 'admin' }), { agencyId: null });
  assert.deepEqual(billingActor({ role: 'agency', agency_type: 'taiwan', agency_id: 11 }), { agencyId: 11 });
  for (const principal of [{ role: 'agency', agency_type: 'philippines', agency_id: 2 }, { role: 'agency', agency_type: 'taiwan' }, { role: 'employer' }, { role: 'worker' }, { role: 'training_center' }, null, undefined]) {
    assert.equal(billingActor(principal), null, JSON.stringify(principal));
  }
  assert.equal(canAccessAgency({ agencyId: null }, 5), true);
  assert.equal(canAccessAgency({ agencyId: 5 }, 5), true);
  assert.equal(canAccessAgency({ agencyId: 5 }, 6), false);
  assert.equal(canAccessAgency(null, 5), false);
});

// ---- 資料庫操作（假的連線池，記錄每一句 SQL）----
function fakePool({ caseRow = { id: 3, case_number: 'C-2026-001', worker_name: 'Maria', employer_name: '王先生', agency_id: 11 }, invoice = { id: 9, agency_id: 11, amount: 10000, voided_at: null, invoice_number: 'INV-202612-00009', case_label: 'C-2026-001 · Maria · 王先生', paid_amount: 4000 }, payment = { id: 21, invoice_id: 9, amount: 4000, voided_at: null } } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      const text = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: text, params });
      if (text.startsWith('SELECT c.id,c.case_number')) return { rowCount: caseRow ? 1 : 0, rows: caseRow ? [caseRow] : [] };
      if (text.startsWith('INSERT INTO hr_invoices(')) return { rowCount: 1, rows: [{ id: 9, created_at: '2026-12-06T02:00:00Z' }] };
      if (text.startsWith('SELECT i.id,i.agency_id,i.amount')) return { rowCount: invoice ? 1 : 0, rows: invoice ? [invoice] : [] };
      if (text.startsWith('INSERT INTO hr_invoice_payments(')) return { rowCount: 1, rows: [{ id: 21 }] };
      if (text.startsWith('SELECT id,invoice_id,amount,voided_at FROM hr_invoice_payments')) return { rowCount: payment ? 1 : 0, rows: payment ? [payment] : [] };
      return { rowCount: 1, rows: [] };
    },
    release() { calls.push({ sql: 'release' }); },
  };
  return { calls, connect: async () => client };
}
const taiwan = { role: 'agency', agency_type: 'taiwan', agency_id: 11, id: 5 };
const sqlOf = (pool, prefix) => pool.calls.find(call => call.sql.startsWith(prefix));
const ended = pool => pool.calls.filter(call => call.sql === 'COMMIT' || call.sql === 'ROLLBACK').map(call => call.sql);

test('沒有權限一律 403，而且完全不碰資料庫', async () => {
  for (const principal of [{ role: 'employer' }, { role: 'worker' }, { role: 'agency', agency_type: 'philippines', agency_id: 2 }, null]) {
    const pool = fakePool();
    for (const result of [
      await createInvoice(pool, principal, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: 1000 }),
      await recordPayment(pool, principal, { invoiceId: 9, amount: 100 }),
      await voidInvoice(pool, principal, { invoiceId: 9, reason: 'x' }),
      await voidPayment(pool, principal, { paymentId: 21, reason: 'x' }),
      await listBilling(pool, principal),
    ]) {
      assert.equal(result.status, 403);
      assert.equal(result.body.code, 'forbidden');
    }
    assert.equal(pool.calls.length, 0);
  }
});

test('欄位不合法時 400，不會開交易', async () => {
  const pool = fakePool();
  assert.equal((await createInvoice(pool, taiwan, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: 0 })).status, 400);
  assert.equal((await recordPayment(pool, taiwan, { invoiceId: 9, amount: 'x' })).status, 400);
  assert.equal((await voidInvoice(pool, taiwan, { invoiceId: 9, reason: '' })).body.code, 'reason_required');
  assert.equal(pool.calls.length, 0);
});

test('開立請款單：以案件負責的台灣仲介為機構，寫入快照與編號並 COMMIT', async () => {
  const pool = fakePool();
  const result = await createInvoice(pool, taiwan, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: '18,000', dueDate: '2026-12-31', description: '第一期' }, 'broker@example.com');
  assert.equal(result.status, 201);
  assert.equal(result.body.invoice_number, 'INV-202612-00009');
  assert.equal(result.body.agency_id, 11);
  assert.deepEqual(sqlOf(pool, 'INSERT INTO hr_invoices(').params, [11, 3, 'C-2026-001 · Maria · 王先生', 'employer', 'service_fee', '第一期', 18000, '2026-12-31', 'broker@example.com']);
  assert.deepEqual(sqlOf(pool, 'UPDATE hr_invoices SET invoice_number').params, [9, 'INV-202612-00009']);
  assert.deepEqual(ended(pool), ['COMMIT']);
  assert.equal(pool.calls.at(-1).sql, 'release');
});

test('開立請款單：找不到案件、別的機構的案件 404；沒有負責仲介 409；都 ROLLBACK 並釋放連線', async () => {
  const missing = fakePool({ caseRow: null });
  assert.equal((await createInvoice(missing, taiwan, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: 100 })).body.code, 'case_not_found');
  const other = fakePool({ caseRow: { id: 3, case_number: 'C', worker_name: 'W', employer_name: 'E', agency_id: 99 } });
  const denied = await createInvoice(other, taiwan, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: 100 });
  assert.equal(denied.status, 404);
  assert.ok(!sqlOf(other, 'INSERT INTO hr_invoices('));
  const none = fakePool({ caseRow: { id: 3, case_number: 'C', worker_name: 'W', employer_name: 'E', agency_id: null } });
  assert.equal((await createInvoice(none, { role: 'admin' }, { caseId: 3, payer: 'employer', feeType: 'service_fee', amount: 100 })).status, 409);
  for (const pool of [missing, other, none]) { assert.deepEqual(ended(pool), ['ROLLBACK']); assert.equal(pool.calls.at(-1).sql, 'release'); }
  // 管理者不限機構
  const admin = fakePool({ caseRow: { id: 3, case_number: 'C', worker_name: 'W', employer_name: 'E', agency_id: 99 } });
  assert.equal((await createInvoice(admin, { role: 'admin' }, { caseId: 3, payer: 'worker', feeType: 'other', amount: 100 })).status, 201);
});

test('登記收款：鎖定請款單、檢查餘額、寫入收款；收清時 settled 為 true', async () => {
  const pool = fakePool();
  const partial = await recordPayment(pool, taiwan, { invoiceId: 9, amount: 2000, paidOn: '2026-12-01', method: 'cash', note: '現金' }, 'broker@example.com');
  assert.equal(partial.status, 201);
  assert.equal(partial.body.paid_amount, 6000);
  assert.equal(partial.body.settled, false);
  assert.match(sqlOf(pool, 'SELECT i.id,i.agency_id,i.amount').sql, /FOR UPDATE OF i$/);
  assert.deepEqual(sqlOf(pool, 'INSERT INTO hr_invoice_payments(').params, [9, 2000, '2026-12-01', 'cash', '現金', 'broker@example.com']);
  assert.deepEqual(ended(pool), ['COMMIT']);
  const full = await recordPayment(fakePool(), taiwan, { invoiceId: 9, amount: 6000 });
  assert.equal(full.body.settled, true);
});

test('登記收款：超收 409、作廢的請款單 409、別的機構 404，且不寫入', async () => {
  const over = fakePool();
  const overpay = await recordPayment(over, taiwan, { invoiceId: 9, amount: 6001 });
  assert.equal(overpay.status, 409);
  assert.equal(overpay.body.code, 'overpay');
  const voided = fakePool({ invoice: { id: 9, agency_id: 11, amount: 10000, voided_at: '2026-12-02T00:00:00Z', invoice_number: 'X', case_label: '', paid_amount: 0 } });
  assert.equal((await recordPayment(voided, taiwan, { invoiceId: 9, amount: 100 })).body.code, 'invoice_void');
  const foreign = fakePool({ invoice: { id: 9, agency_id: 99, amount: 10000, voided_at: null, invoice_number: 'X', case_label: '', paid_amount: 0 } });
  assert.equal((await recordPayment(foreign, taiwan, { invoiceId: 9, amount: 100 })).status, 404);
  const missing = fakePool({ invoice: null });
  assert.equal((await recordPayment(missing, taiwan, { invoiceId: 9, amount: 100 })).status, 404);
  for (const pool of [over, voided, foreign, missing]) {
    assert.ok(!sqlOf(pool, 'INSERT INTO hr_invoice_payments('));
    assert.deepEqual(ended(pool), ['ROLLBACK']);
  }
});

test('作廢請款單：已有有效收款要先作廢收款；成功時保留紀錄（只標記作廢）', async () => {
  const paid = fakePool();
  const blocked = await voidInvoice(paid, taiwan, { invoiceId: 9, reason: '開錯' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'has_payments');
  const clean = fakePool({ invoice: { id: 9, agency_id: 11, amount: 10000, voided_at: null, invoice_number: 'INV-202612-00009', case_label: 'C', paid_amount: 0 } });
  const done = await voidInvoice(clean, taiwan, { invoiceId: 9, reason: '開錯' }, 'broker@example.com');
  assert.equal(done.status, 200);
  const update = sqlOf(clean, 'UPDATE hr_invoices SET voided_at=NOW()');
  assert.deepEqual(update.params, [9, 'broker@example.com', '開錯']);
  assert.ok(!clean.calls.some(call => /DELETE/i.test(call.sql)), '財務紀錄不能被刪除');
  const again = fakePool({ invoice: { id: 9, agency_id: 11, amount: 10000, voided_at: '2026-12-02T00:00:00Z', invoice_number: 'X', case_label: '', paid_amount: 0 } });
  assert.equal((await voidInvoice(again, taiwan, { invoiceId: 9, reason: 'a' })).body.code, 'already_void');
});

test('作廢收款：只標記作廢；重複作廢 409；找不到或別的機構 404', async () => {
  const pool = fakePool();
  const done = await voidPayment(pool, taiwan, { paymentId: 21, reason: '登記錯誤' }, 'broker@example.com');
  assert.equal(done.status, 200);
  assert.equal(done.body.amount, 4000);
  assert.deepEqual(sqlOf(pool, 'UPDATE hr_invoice_payments SET voided_at=NOW()').params, [21, 'broker@example.com', '登記錯誤']);
  assert.ok(!pool.calls.some(call => /DELETE/i.test(call.sql)));
  assert.equal((await voidPayment(fakePool({ payment: { id: 21, invoice_id: 9, amount: 1, voided_at: 'x' } }), taiwan, { paymentId: 21, reason: 'a' })).body.code, 'already_void');
  assert.equal((await voidPayment(fakePool({ payment: null }), taiwan, { paymentId: 21, reason: 'a' })).status, 404);
  const foreign = fakePool({ invoice: { id: 9, agency_id: 99, amount: 1, voided_at: null, invoice_number: 'X', case_label: '', paid_amount: 1 } });
  assert.equal((await voidPayment(foreign, taiwan, { paymentId: 21, reason: 'a' })).status, 404);
  assert.deepEqual(ended(foreign), ['ROLLBACK']);
});

test('清單：台灣仲介只查自己機構、管理者不限；請款單帶收款與對帳摘要', async () => {
  const queries = [];
  const db = {
    async query(sql, params) {
      const text = sql.replace(/\s+/g, ' ').trim();
      queries.push({ sql: text, params });
      if (text.includes('FROM hr_invoices i')) return { rows: [{ id: 9, amount: 10000, paid_amount: 4000, voided_at: null, due_date: '2020-01-01' }] };
      if (text.includes('FROM hr_invoice_payments')) return { rows: [{ id: 21, invoice_id: 9, amount: 4000 }] };
      return { rows: [{ id: 3, case_number: 'C', agency_id: 11 }] };
    },
  };
  const result = await listBilling(db, taiwan, '2026-12-06');
  assert.equal(result.status, 200);
  assert.equal(result.body.invoices[0].payments[0].id, 21);
  assert.equal(result.body.summary.outstanding, 6000);
  assert.equal(result.body.summary.overdueCount, 1);
  assert.deepEqual(queries[0].params, [11]);
  queries.length = 0;
  await listBilling(db, { role: 'admin' }, '2026-12-06');
  assert.deepEqual(queries[0].params, [null]);
});

test('資料表：請款單與收款都不會連帶被刪（案件刪除只清空關聯），並登記到啟動遷移', async () => {
  resetMigrationJobs();
  const statements = [];
  await ensureBillingSchema({ query: async sql => { statements.push(sql.replace(/\s+/g, ' ')); return { rows: [] }; } });
  const text = statements.join('\n');
  assert.match(text, /CREATE TABLE IF NOT EXISTS hr_invoices/);
  assert.match(text, /CREATE TABLE IF NOT EXISTS hr_invoice_payments/);
  assert.match(text, /case_id BIGINT REFERENCES hr_cases\(id\) ON DELETE SET NULL/);
  assert.match(text, /CHECK\(amount > 0\)/);
  const registry = await read('../src/lib/hr-migrations.js');
  assert.ok(registry.includes("['billing', () => ensureBillingSchema(pool)]"));
  resetMigrationJobs();
});

test('路由、頁面都接上了：權限、同源檢查、操作紀錄、台灣仲介工作區與管理者案件管理', async () => {
  const route = await read('../src/app/api/hr/billing/route.js');
  assert.ok(route.includes('if (!billingActor(principal)) return { error: fail(\'forbidden\', 403) };'));
  assert.equal((route.match(/requestIsSameOrigin\(request\)/g) || []).length, 2, 'POST 與 PATCH 都要檢查同源');
  assert.ok(!/export async function DELETE/.test(route), '財務紀錄不提供刪除');
  for (const type of ["'invoice'", "'payment'", "'void-invoice'", "'void-payment'"]) assert.ok(route.includes(`body.type === ${type}`), type);
  assert.ok(route.includes('recordAdminAction') && route.includes('recordAgencyAction'));
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("import HrBilling from '@/components/HrBilling';"));
  assert.ok(portal.includes("{activeWorkspaceTab==='agencyEmployer'&&isTaiwanOperator && !editingEmployer && <HrBilling/>}"));
  const management = await read('../src/components/HrManagement.jsx');
  assert.ok(management.includes("['billing','費用與請款',null]"));
  assert.ok(management.includes("{caseView==='billing'?<HrBilling admin={data.role==='admin'}/>:"));
});

test('英文：每個項目、每個伺服器錯誤代碼、狀態、方式都有中英文，管理者頁籤標籤已接進 translateHrText', async () => {
  const source = await read('../src/components/HrBilling.jsx');
  const zh = source.slice(source.indexOf('  zh: {'), source.indexOf('  en: {'));
  const en = source.slice(source.indexOf('  en: {'), source.indexOf('const blankInvoice'));
  assert.ok(zh.length > 500 && en.length > 500);
  for (const code of Object.keys(BILLING_ERRORS)) {
    assert.ok(new RegExp(`\\b${code}:`).test(zh), `zh 缺少錯誤：${code}`);
    assert.ok(new RegExp(`\\b${code}:`).test(en), `en 缺少錯誤：${code}`);
  }
  for (const key of [...BILLING_FEE_TYPES, ...BILLING_PAYERS, ...BILLING_METHODS, 'unpaid', 'partial', 'paid', 'void', 'origin']) {
    assert.ok(new RegExp(`\\b${key}:`).test(zh), `zh 缺少：${key}`);
    assert.ok(new RegExp(`\\b${key}:`).test(en), `en 缺少：${key}`);
  }
  // 中英文文案的欄位名稱必須一一對應（含 summary、filters 等區塊）。
  const keysOf = block => [...block.matchAll(/^\s{4}([a-zA-Z]+):/gm)].map(match => match[1]).sort();
  assert.deepEqual(keysOf(en), keysOf(zh), '中英文文案欄位不一致');
  const billingEn = await read('../src/lib/hr-translations-billing.js');
  assert.ok(billingEn.includes("'費用與請款': 'Fees & Invoices'"));
  const translations = await read('../src/lib/hr-translations.jsx');
  assert.ok(translations.includes('BILLING_EN[trimmed]'));
});

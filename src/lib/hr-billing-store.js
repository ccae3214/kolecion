// 費用與請款的資料庫操作（請款單、收款）。規則與純函式在 hr-billing.js。
// 每個操作回傳 { status, body }；錯誤是 { error, code }，畫面依 code 顯示對應語言。
import { migrateOnce } from './migrate-once.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';
import {
  BILLING_ERRORS, billingActor, canAccessAgency, formatInvoiceNumber, normalizeInvoiceInput, normalizePaymentInput, normalizeVoidInput, summarizeInvoices,
} from './hr-billing.js';

const fail = (status, code) => ({ status, body: { error: BILLING_ERRORS[code] || code, code } });

export function ensureBillingSchema(db) { return migrateOnce('billing', () => migrateBillingSchema(db)); }

async function migrateBillingSchema(db) {
  // 案件、機構用快照／SET NULL：案件被刪除時財務紀錄仍保留，不會連帶消失。
  await db.query(`CREATE TABLE IF NOT EXISTS hr_invoices (
    id BIGSERIAL PRIMARY KEY,
    invoice_number TEXT UNIQUE,
    agency_id BIGINT NOT NULL REFERENCES hr_agencies(id),
    case_id BIGINT REFERENCES hr_cases(id) ON DELETE SET NULL,
    case_label TEXT NOT NULL DEFAULT '',
    payer TEXT NOT NULL CHECK(payer IN ('employer','worker')),
    fee_type TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL CHECK(amount > 0),
    due_date DATE,
    voided_at TIMESTAMPTZ,
    voided_by TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_invoices_agency ON hr_invoices(agency_id, id DESC)');
  await db.query('CREATE INDEX IF NOT EXISTS hr_invoices_case ON hr_invoices(case_id)');
  await db.query(`CREATE TABLE IF NOT EXISTS hr_invoice_payments (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES hr_invoices(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount > 0),
    paid_on DATE NOT NULL,
    method TEXT NOT NULL DEFAULT 'transfer',
    note TEXT NOT NULL DEFAULT '',
    voided_at TIMESTAMPTZ,
    voided_by TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT '',
    recorded_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_invoice_payments_invoice ON hr_invoice_payments(invoice_id, id)');
}

const INVOICE_COLUMNS = `i.id,i.invoice_number,i.agency_id,a.name AS agency_name,i.case_id,i.case_label,i.payer,i.fee_type,i.description,i.amount,
  to_char(i.due_date,'YYYY-MM-DD') AS due_date,i.voided_at,i.voided_by,i.void_reason,i.created_by,i.created_at,
  COALESCE((SELECT SUM(p.amount) FROM hr_invoice_payments p WHERE p.invoice_id=i.id AND p.voided_at IS NULL),0)::int AS paid_amount`;

// 清單：請款單（含收款）、可開單的案件、對帳摘要。台灣仲介只看自己機構；管理者看全部。
export async function listBilling(db, principal, today) {
  const actor = billingActor(principal);
  if (!actor) return fail(403, 'forbidden');
  const invoices = (await db.query(`SELECT ${INVOICE_COLUMNS} FROM hr_invoices i JOIN hr_agencies a ON a.id=i.agency_id
      WHERE ($1::bigint IS NULL OR i.agency_id=$1) ORDER BY i.id DESC LIMIT 500`, [actor.agencyId])).rows || [];
  const ids = invoices.map(row => Number(row.id));
  const payments = ids.length
    ? (await db.query(`SELECT id,invoice_id,amount,to_char(paid_on,'YYYY-MM-DD') AS paid_on,method,note,voided_at,voided_by,void_reason,recorded_by,created_at
        FROM hr_invoice_payments WHERE invoice_id=ANY($1::bigint[]) ORDER BY id`, [ids])).rows || []
    : [];
  const byInvoice = new Map();
  for (const payment of payments) {
    if (!byInvoice.has(Number(payment.invoice_id))) byInvoice.set(Number(payment.invoice_id), []);
    byInvoice.get(Number(payment.invoice_id)).push(payment);
  }
  const cases = (await db.query(`SELECT * FROM (
      SELECT c.id,c.case_number,w.name AS worker_name,e.name AS employer_name,${caseTaiwanAgencySql('c', 'e')} AS agency_id
      FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id JOIN hr_workers w ON w.id=c.worker_id) x
      WHERE x.agency_id IS NOT NULL AND ($1::bigint IS NULL OR x.agency_id=$1) ORDER BY x.id DESC LIMIT 500`, [actor.agencyId])).rows || [];
  const rows = invoices.map(row => ({ ...row, payments: byInvoice.get(Number(row.id)) || [] }));
  return { status: 200, body: { invoices: rows, cases, summary: summarizeInvoices(rows, today), canManage: true } };
}

// 鎖定請款單並確認操作者能動這個機構的資料。
async function lockInvoice(client, actor, invoiceId) {
  const found = await client.query(`SELECT i.id,i.agency_id,i.amount,i.voided_at,i.invoice_number,i.case_label,
      COALESCE((SELECT SUM(p.amount) FROM hr_invoice_payments p WHERE p.invoice_id=i.id AND p.voided_at IS NULL),0)::int AS paid_amount
      FROM hr_invoices i WHERE i.id=$1 FOR UPDATE OF i`, [invoiceId]);
  const invoice = found.rows?.[0];
  if (!invoice || !canAccessAgency(actor, invoice.agency_id)) return { error: fail(404, 'invoice_not_found') };
  return { invoice };
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query(result.error || (result.status && result.status >= 400) ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// 開立請款單。台灣仲介只能對自己機構負責的案件開單；管理者以案件負責的台灣仲介為準。
export async function createInvoice(pool, principal, body, actorName = '') {
  const actor = billingActor(principal);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeInvoiceInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const found = await client.query(`SELECT c.id,c.case_number,w.name AS worker_name,e.name AS employer_name,${caseTaiwanAgencySql('c', 'e')} AS agency_id
        FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1`, [value.caseId]);
    const caseRow = found.rows?.[0];
    if (!caseRow) return fail(404, 'case_not_found');
    if (!caseRow.agency_id) return fail(409, 'no_agency');
    if (!canAccessAgency(actor, caseRow.agency_id)) return fail(404, 'case_not_found');
    const label = [caseRow.case_number, caseRow.worker_name, caseRow.employer_name].filter(Boolean).join(' · ');
    const inserted = await client.query(`INSERT INTO hr_invoices(agency_id,case_id,case_label,payer,fee_type,description,amount,due_date,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9) RETURNING id,created_at`,
    [caseRow.agency_id, caseRow.id, label, value.payer, value.feeType, value.description, value.amount, value.dueDate, String(actorName).slice(0, 254)]);
    const { id, created_at: createdAt } = inserted.rows[0];
    const invoiceNumber = formatInvoiceNumber(id, createdAt);
    await client.query('UPDATE hr_invoices SET invoice_number=$2 WHERE id=$1', [id, invoiceNumber]);
    return { status: 201, body: { ok: true, id, invoice_number: invoiceNumber, case_label: label, agency_id: caseRow.agency_id, amount: value.amount, payer: value.payer, fee_type: value.feeType } };
  });
}

// 登記收款：可分次；總收款不能超過請款金額；作廢的請款單不能收款。
export async function recordPayment(pool, principal, body, actorName = '') {
  const actor = billingActor(principal);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizePaymentInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const locked = await lockInvoice(client, actor, value.invoiceId);
    if (locked.error) return locked.error;
    const { invoice } = locked;
    if (invoice.voided_at) return fail(409, 'invoice_void');
    if (value.amount > Number(invoice.amount) - Number(invoice.paid_amount)) return fail(409, 'overpay');
    const inserted = await client.query(`INSERT INTO hr_invoice_payments(invoice_id,amount,paid_on,method,note,recorded_by)
        VALUES($1,$2,$3::date,$4,$5,$6) RETURNING id`, [invoice.id, value.amount, value.paidOn, value.method, value.note, String(actorName).slice(0, 254)]);
    const paid = Number(invoice.paid_amount) + value.amount;
    return { status: 201, body: { ok: true, id: inserted.rows[0].id, invoice_id: invoice.id, invoice_number: invoice.invoice_number, agency_id: invoice.agency_id, case_label: invoice.case_label, amount: value.amount, paid_amount: paid, settled: paid >= Number(invoice.amount) } };
  });
}

// 作廢請款單：已有有效收款時要先作廢收款。紀錄保留。
export async function voidInvoice(pool, principal, body, actorName = '') {
  const actor = billingActor(principal);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeVoidInput(body, 'invoiceId', 'bad_invoice');
  if (parsed.error) return fail(400, parsed.error);
  return inTransaction(pool, async client => {
    const locked = await lockInvoice(client, actor, parsed.value.id);
    if (locked.error) return locked.error;
    const { invoice } = locked;
    if (invoice.voided_at) return fail(409, 'already_void');
    if (Number(invoice.paid_amount) > 0) return fail(409, 'has_payments');
    await client.query('UPDATE hr_invoices SET voided_at=NOW(),voided_by=$2,void_reason=$3 WHERE id=$1', [invoice.id, String(actorName).slice(0, 254), parsed.value.reason]);
    return { status: 200, body: { ok: true, id: invoice.id, invoice_number: invoice.invoice_number, agency_id: invoice.agency_id, case_label: invoice.case_label } };
  });
}

// 作廢收款（登記錯誤時用）：請款單的已收金額會自動減少。
export async function voidPayment(pool, principal, body, actorName = '') {
  const actor = billingActor(principal);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeVoidInput(body, 'paymentId', 'bad_payment');
  if (parsed.error) return fail(400, parsed.error);
  return inTransaction(pool, async client => {
    const found = await client.query('SELECT id,invoice_id,amount,voided_at FROM hr_invoice_payments WHERE id=$1 FOR UPDATE', [parsed.value.id]);
    const payment = found.rows?.[0];
    if (!payment) return fail(404, 'payment_not_found');
    const locked = await lockInvoice(client, actor, payment.invoice_id);
    if (locked.error) return fail(404, 'payment_not_found');
    if (payment.voided_at) return fail(409, 'already_void');
    await client.query('UPDATE hr_invoice_payments SET voided_at=NOW(),voided_by=$2,void_reason=$3 WHERE id=$1', [payment.id, String(actorName).slice(0, 254), parsed.value.reason]);
    return { status: 200, body: { ok: true, id: payment.id, invoice_id: payment.invoice_id, invoice_number: locked.invoice.invoice_number, agency_id: locked.invoice.agency_id, case_label: locked.invoice.case_label, amount: payment.amount } };
  });
}

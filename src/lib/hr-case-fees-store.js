// Case-fee DB operations (admin-only). Rules/pure helpers live in hr-case-fees.js.
import { migrateOnce } from './migrate-once.js';
import { CASE_FEE_ERRORS, defaultFeePlan, isAdminPrincipal, normalizeFeeInput, normalizeFeeVoidInput } from './hr-case-fees.js';

const fail = (status, code) => ({ status, body: { error: CASE_FEE_ERRORS[code] || code, code } });

export function ensureCaseFeeSchema(db) { return migrateOnce('case-fees', () => migrateCaseFeeSchema(db)); }

async function migrateCaseFeeSchema(db) {
  // Case rows may be removed later: keep fee rows (SET NULL). Fees are never hard-deleted, only voided.
  await db.query(`CREATE TABLE IF NOT EXISTS hr_case_fees (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT REFERENCES hr_cases(id) ON DELETE SET NULL,
    case_label TEXT NOT NULL DEFAULT '',
    fee_type TEXT NOT NULL CHECK(fee_type IN ('certification_fee','chinese_training_fee','medical_first','medical_recheck','placement_fee')),
    payer TEXT NOT NULL CHECK(payer IN ('employer','worker')),
    amount NUMERIC(12,2) NOT NULL CHECK(amount > 0),
    status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','paid')),
    paid_on DATE,
    note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    voided_at TIMESTAMPTZ,
    voided_by TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT ''
  )`);
  await db.query('ALTER TABLE hr_case_fees ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ');
  await db.query("ALTER TABLE hr_case_fees ADD COLUMN IF NOT EXISTS voided_by TEXT NOT NULL DEFAULT ''");
  await db.query("ALTER TABLE hr_case_fees ADD COLUMN IF NOT EXISTS void_reason TEXT NOT NULL DEFAULT ''");
  await db.query('CREATE INDEX IF NOT EXISTS hr_case_fees_case ON hr_case_fees(case_id, id)');
}

const COLUMNS = `id,case_id,case_label,fee_type,payer,amount::float8 AS amount,status,to_char(paid_on,'YYYY-MM-DD') AS paid_on,note,created_by,created_at,voided_at,voided_by,void_reason`;

async function caseRow(db, caseId) {
  const id = Number(caseId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return (await db.query('SELECT id,case_number,job_type FROM hr_cases WHERE id=$1', [id])).rows?.[0] || null;
}

async function ensureDefaultCaseFees(db, found, actor) {
  const label = found.case_number || `#${found.id}`;
  // Include voided rows too: a voided fee type was intentionally removed and must not be auto-resurrected.
  const existing = new Set(((await db.query('SELECT fee_type FROM hr_case_fees WHERE case_id=$1', [found.id])).rows || []).map(row => row.fee_type));
  const created = [];
  for (const item of defaultFeePlan(found.job_type)) {
    if (existing.has(item.feeType)) continue;
    const inserted = await db.query(`INSERT INTO hr_case_fees(case_id,case_label,fee_type,payer,amount,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [found.id, label, item.feeType, item.payer, item.amount, String(actor || '')]);
    created.push(inserted.rows[0].id);
  }
  return { created: created.length, label };
}

// Auto-create default fees when a case is hired (idempotent; does not duplicate existing/voided types).
export async function ensureDefaultCaseFeesForCase(db, caseId, actor) {
  const found = await caseRow(db, caseId);
  if (!found) return { created: 0 };
  return ensureDefaultCaseFees(db, found, actor);
}

export async function listCaseFees(db, principal, caseId) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const found = await caseRow(db, caseId);
  if (!found) return fail(404, 'bad_case');
  // Auto-create default fees by job type (idempotent; existing/voided types are not duplicated).
  await ensureDefaultCaseFees(db, found, 'system:auto');
  const rows = (await db.query(`SELECT ${COLUMNS} FROM hr_case_fees WHERE case_id=$1 ORDER BY id`, [found.id])).rows || [];
  return { status: 200, body: { fees: rows, jobType: found.job_type || '', caseNumber: found.case_number } };
}

export async function listHiredCaseFeesCases(db, principal) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const rows = (await db.query(`SELECT c.id,c.case_number,c.job_type,w.name AS worker_name,e.name AS employer_name
      FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
      WHERE EXISTS (SELECT 1 FROM hr_job_order_candidates cand WHERE cand.case_id=c.id AND cand.status='passed')
      ORDER BY c.id DESC LIMIT 500`)).rows || [];
  return { status: 200, body: { cases: rows } };
}

// Create one fee, or plan:true to create default fees by job type (skips existing/voided types).
export async function createCaseFees(db, principal, body, actor) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const found = await caseRow(db, body?.caseId);
  if (!found) return fail(404, 'bad_case');
  const label = found.case_number || `#${found.id}`;
  if (body?.plan === true) {
    const result = await ensureDefaultCaseFees(db, found, actor);
    return { status: 201, body: { ok: true, created: result.created, caseLabel: label } };
  }
  const parsed = normalizeFeeInput(body);
  if (parsed.code) return fail(400, parsed.code);
  const v = parsed.value;
  const inserted = await db.query(`INSERT INTO hr_case_fees(case_id,case_label,fee_type,payer,amount,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [found.id, label, v.feeType, v.payer, v.amount, v.note || '', actor]);
  return { status: 201, body: { ok: true, id: inserted.rows[0].id, caseLabel: label, feeType: v.feeType, amount: v.amount } };
}

export async function updateCaseFee(db, principal, body) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const id = Number(body?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return fail(404, 'bad_fee');
  const parsed = normalizeFeeInput(body, { partial: true });
  if (parsed.code) return fail(400, parsed.code);
  const v = parsed.value;
  const current = (await db.query('SELECT id,case_label,fee_type,voided_at FROM hr_case_fees WHERE id=$1', [id])).rows?.[0];
  if (!current) return fail(404, 'bad_fee');
  if (current.voided_at) return fail(409, 'already_void');
  const sets = []; const params = [];
  const push = (column, value) => { params.push(value); sets.push(`${column}=$${params.length}`); };
  if (v.amount !== undefined) push('amount', v.amount);
  if (v.note !== undefined) push('note', v.note);
  if (v.status !== undefined) {
    push('status', v.status);
    if (v.status === 'unpaid') push('paid_on', null);
    else if (v.paidOn === undefined) sets.push('paid_on=COALESCE(paid_on,CURRENT_DATE)');
  }
  if (v.paidOn !== undefined && !(v.status === 'unpaid')) push('paid_on', v.paidOn);
  if (!sets.length) return fail(400, 'bad_action');
  params.push(id);
  await db.query(`UPDATE hr_case_fees SET ${sets.join(',')},updated_at=NOW() WHERE id=$${params.length}`, params);
  return { status: 200, body: { ok: true, id, caseLabel: current.case_label, feeType: current.fee_type } };
}

// Void (not delete): preserves accounting/audit trail; no hard delete.
export async function voidCaseFee(db, principal, body, actor) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const parsed = normalizeFeeVoidInput(body);
  if (parsed.code) return fail(parsed.code === 'bad_fee' ? 404 : 400, parsed.code);
  const { id, reason } = parsed.value;
  const current = (await db.query('SELECT id,case_label,fee_type,voided_at FROM hr_case_fees WHERE id=$1', [id])).rows?.[0];
  if (!current) return fail(404, 'bad_fee');
  if (current.voided_at) return fail(409, 'already_void');
  await db.query("UPDATE hr_case_fees SET voided_at=NOW(),voided_by=$2,void_reason=$3,updated_at=NOW() WHERE id=$1", [id, String(actor || '').slice(0, 254), reason]);
  return { status: 200, body: { ok: true, id, caseLabel: current.case_label, feeType: current.fee_type } };
}

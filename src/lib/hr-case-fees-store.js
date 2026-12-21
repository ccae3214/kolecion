// Case-fee DB operations (admin-only). Rules/pure helpers live in hr-case-fees.js.
import { migrateOnce } from './migrate-once.js';
import { assembleMonthlyFeeReport, CASE_FEE_ERRORS, CASE_FEE_LABELS, defaultFeePlan, formatFeeAmount, isAdminPrincipal, normalizeFeeBatchInput, normalizeFeeInput, normalizeFeeMonth, normalizeFeeVoidInput } from './hr-case-fees.js';

const fail = (status, code) => ({ status, body: { error: CASE_FEE_ERRORS[code] || code, code } });

// 操作紀錄的逐筆明細：摘要說「更新 5 筆」時，管理員要能展開看到是哪 5 筆、改了什麼。
// 欄位名稱直接用中文，與本身也是中文的系統管理員操作紀錄一致。
const AUDIT_FEE_COLUMNS = `id,case_label,fee_type,payer,amount,status,to_char(paid_on,'YYYY-MM-DD') AS paid_on,note,void_reason`;
const feeName = type => CASE_FEE_LABELS.zh[type] || type || '費用';
const auditLabel = row => `${row.case_label || ''} · ${feeName(row.fee_type)}`.trim();
const paymentFields = row => ({
  費目: feeName(row.fee_type),
  付款人: row.payer === 'employer' ? '雇主' : '工作者',
  金額: formatFeeAmount(row.amount, row.fee_type),
  收款狀態: row.status === 'paid' ? '已收' : '未收',
  收款日: row.paid_on || '—',
  備註: row.note || '—',
});
const voidFields = row => ({ 狀態: row.voided_at ? '已作廢' : '有效', 作廢原因: row.void_reason || '—' });
const auditDetail = (row, before, after) => ({ id: Number(row.id), label: auditLabel(row), before, after });
const changedFields = (before, after) => {
  const b = {}, a = {};
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (String(before?.[key] ?? '') === String(after?.[key] ?? '')) continue;
    b[key] = before?.[key] ?? '—';
    a[key] = after?.[key] ?? '—';
  }
  return Object.keys(a).length ? { before: b, after: a } : { before: null, after: null };
};

export function ensureCaseFeeSchema(db) { return migrateOnce('case-fees', () => migrateCaseFeeSchema(db)); }

async function migrateCaseFeeSchema(db) {
  // Case rows may be removed later: keep fee rows (SET NULL). Fees are never hard-deleted, only voided.
  await db.query(`CREATE TABLE IF NOT EXISTS hr_case_fees (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT REFERENCES hr_cases(id) ON DELETE SET NULL,
    case_label TEXT NOT NULL DEFAULT '',
    fee_type TEXT NOT NULL CHECK(fee_type IN ('certification_fee','chinese_training_fee','cav_training_fee','medical_first','medical_recheck','placement_fee')),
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
  await db.query(`DO $$
  DECLARE cname text;
  BEGIN
    SELECT con.conname INTO cname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'hr_case_fees' AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%fee_type%'
    LIMIT 1;
    IF cname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE hr_case_fees DROP CONSTRAINT %I', cname);
    END IF;
    ALTER TABLE hr_case_fees ADD CONSTRAINT hr_case_fees_fee_type_check
      CHECK (fee_type IN ('certification_fee','chinese_training_fee','cav_training_fee','medical_first','medical_recheck','placement_fee'));
  EXCEPTION WHEN others THEN NULL;
  END $$;`);
  // One-time correction for the earlier mislabeling: domestic non-voided chinese_training_fee rows
  // created at Q8 amount (29000) were meant to be CAV training fee. Do not touch real Kolecion
  // Chinese training fee rows (20000) and do not create duplicates.
  await db.query(`UPDATE hr_case_fees f
    SET fee_type='cav_training_fee', updated_at=NOW()
    FROM hr_cases c
    WHERE f.case_id=c.id
      AND c.job_type IN ('家庭看護','家庭幫傭')
      AND f.fee_type='chinese_training_fee'
      AND f.voided_at IS NULL
      AND f.amount = 29000
      AND NOT EXISTS (
        SELECT 1 FROM hr_case_fees x
        WHERE x.case_id=f.case_id AND x.fee_type='cav_training_fee' AND x.voided_at IS NULL
      )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_case_fees_case ON hr_case_fees(case_id, id)');
}

const COLUMNS = `id,case_id,case_label,fee_type,payer,amount::float8 AS amount,status,to_char(paid_on,'YYYY-MM-DD') AS paid_on,note,created_by,created_at,voided_at,voided_by,void_reason`;

async function caseRow(db, caseId) {
  const id = Number(caseId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return (await db.query('SELECT id,case_number,job_type,medical_status FROM hr_cases WHERE id=$1', [id])).rows?.[0] || null;
}

async function ensureDefaultCaseFees(db, found, actor) {
  const label = found.case_number || `#${found.id}`;
  // Include voided rows too: a voided fee type was intentionally removed and must not be auto-resurrected.
  const existing = new Set(((await db.query('SELECT fee_type FROM hr_case_fees WHERE case_id=$1', [found.id])).rows || []).map(row => row.fee_type));
  const created = [];
  for (const item of defaultFeePlan(found.job_type)) {
    if (existing.has(item.feeType)) continue;
    const inserted = await db.query(`INSERT INTO hr_case_fees(case_id,case_label,fee_type,payer,amount,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${AUDIT_FEE_COLUMNS}`,
      [found.id, label, item.feeType, item.payer, item.amount, String(actor || '')]);
    created.push(inserted.rows[0]);
  }
  return { created: created.length, label, rows: created };
}

// Auto-create default fees when a case is hired (idempotent; does not duplicate existing/voided types).
export async function ensureDefaultCaseFeesForCase(db, caseId, actor) {
  const found = await caseRow(db, caseId);
  if (!found) return { created: 0 };
  const result = await ensureDefaultCaseFees(db, found, actor);
  return { created: result.created, label: result.label };
}

export async function listCaseFees(db, principal, caseId) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const found = await caseRow(db, caseId);
  if (!found) return fail(404, 'bad_case');
  // 讀取不做任何寫入：舊案件由管理員用「依職類建立預設費用」補齊。
  const rows = (await db.query(`SELECT ${COLUMNS} FROM hr_case_fees WHERE case_id=$1 ORDER BY id`, [found.id])).rows || [];
  return { status: 200, body: { fees: rows, jobType: found.job_type || '', caseNumber: found.case_number, medicalStatus: found.medical_status || '' } };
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
    const auditDetails = result.rows.map(row => auditDetail(row, null, paymentFields(row)));
    return { status: 201, body: { ok: true, created: result.created, caseLabel: label, auditDetails } };
  }
  const parsed = normalizeFeeInput(body);
  if (parsed.code) return fail(400, parsed.code);
  const v = parsed.value;
  const inserted = await db.query(`INSERT INTO hr_case_fees(case_id,case_label,fee_type,payer,amount,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${AUDIT_FEE_COLUMNS}`,
    [found.id, label, v.feeType, v.payer, v.amount, v.note || '', actor]);
  const row = inserted.rows[0];
  return { status: 201, body: { ok: true, id: Number(row.id), caseLabel: label, feeType: v.feeType, amount: v.amount, auditDetails: [auditDetail(row, null, paymentFields(row))] } };
}

export async function updateCaseFee(db, principal, body) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const id = Number(body?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return fail(404, 'bad_fee');
  const parsed = normalizeFeeInput(body, { partial: true });
  if (parsed.code) return fail(400, parsed.code);
  const v = parsed.value;
  const current = (await db.query(`SELECT ${AUDIT_FEE_COLUMNS},voided_at FROM hr_case_fees WHERE id=$1`, [id])).rows?.[0];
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
  const after = (await db.query(`SELECT ${AUDIT_FEE_COLUMNS},voided_at FROM hr_case_fees WHERE id=$1`, [id])).rows?.[0] || current;
  const diff = changedFields(paymentFields(current), paymentFields(after));
  const auditDetails = [auditDetail(after, diff.before, diff.after)];
  return { status: 200, body: { ok: true, id, caseLabel: current.case_label, feeType: current.fee_type, auditDetails } };
}

// 批次更新同一案件的費用（不改金額、不作廢；只動未作廢的列）。
export async function batchUpdateCaseFees(db, principal, body) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const parsed = normalizeFeeBatchInput(body);
  if (parsed.code) return fail(400, parsed.code);
  const { caseId, status, ids, paidOn } = parsed.value;
  const found = await caseRow(db, caseId);
  if (!found) return fail(404, 'bad_case');
  // 先記下即將被改的幾筆，更新後用同一批 id 對照，操作紀錄才看得到「是哪幾筆」。
  // 批次套用收款日只套未收的：已收款的收款日是既有紀錄，不能被批次日期覆寫
  // （前端也只送未收的 id，這裡再擋一次，舊版前端或直接呼叫 API 都不會覆寫）。
  const onlyUnpaid = status === 'paid' && Boolean(paidOn);
  const scopeParams = [found.id];
  let scope = `case_id=$1 AND voided_at IS NULL${onlyUnpaid ? ` AND status<>'paid'` : ''}`;
  if (ids) { scopeParams.push(ids); scope += ` AND id=ANY($2::bigint[])`; }
  const beforeRows = (await db.query(`SELECT ${AUDIT_FEE_COLUMNS} FROM hr_case_fees WHERE ${scope} ORDER BY id`, scopeParams)).rows || [];
  const params = [status];
  let paidOnSet = 'paid_on=COALESCE(paid_on,CURRENT_DATE)';
  if (status === 'unpaid') paidOnSet = 'paid_on=NULL';
  else if (paidOn) { params.push(paidOn); paidOnSet = `paid_on=$${params.length}`; }
  params.push(found.id);
  let where = `case_id=$${params.length} AND voided_at IS NULL${onlyUnpaid ? ` AND status<>'paid'` : ''}`;
  if (ids) { params.push(ids); where += ` AND id=ANY($${params.length}::bigint[])`; }
  const rows = (await db.query(`UPDATE hr_case_fees SET status=$1,${paidOnSet},updated_at=NOW() WHERE ${where} RETURNING ${AUDIT_FEE_COLUMNS}`, params)).rows || [];
  const beforeById = new Map(beforeRows.map(row => [Number(row.id), row]));
  const auditDetails = rows.map(row => {
    const before = beforeById.get(Number(row.id)) || row;
    return auditDetail(row, paymentFields(before), paymentFields(row));
  });
  return { status: 200, body: { ok: true, updated: rows.length, ids: rows.map(row => Number(row.id)), caseLabel: found.case_number || `#${found.id}`, auditDetails } };
}

// Void (not delete): preserves accounting/audit trail; no hard delete.
export async function voidCaseFee(db, principal, body, actor) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const parsed = normalizeFeeVoidInput(body);
  if (parsed.code) return fail(parsed.code === 'bad_fee' ? 404 : 400, parsed.code);
  const { id, reason } = parsed.value;
  const current = (await db.query(`SELECT ${AUDIT_FEE_COLUMNS},voided_at FROM hr_case_fees WHERE id=$1`, [id])).rows?.[0];
  if (!current) return fail(404, 'bad_fee');
  if (current.voided_at) return fail(409, 'already_void');
  await db.query("UPDATE hr_case_fees SET voided_at=NOW(),voided_by=$2,void_reason=$3,updated_at=NOW() WHERE id=$1", [id, String(actor || '').slice(0, 254), reason]);
  const after = (await db.query(`SELECT ${AUDIT_FEE_COLUMNS},voided_at FROM hr_case_fees WHERE id=$1`, [id])).rows?.[0] || { ...current, voided_at: new Date().toISOString(), void_reason: reason };
  const auditDetails = [auditDetail(after, voidFields(current), voidFields(after))];
  return { status: 200, body: { ok: true, id, caseLabel: current.case_label, feeType: current.fee_type, auditDetails } };
}

// 每月錄用與應收費用：列出已錄用案件（依錄用日分月）與其費用。
// 讀取不補建費用；舊案件由管理員用「依職類建立預設費用」補齊。
const HIRED_CASE_LIMIT = 20000;
export async function monthlyCaseFeeReport(db, principal, monthInput) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  let month = null;
  if (monthInput !== undefined && monthInput !== null && String(monthInput).trim() !== '') {
    month = normalizeFeeMonth(monthInput);
    if (!month) return fail(400, 'bad_month');
  }
  const cases = (await db.query(`SELECT c.id,c.case_number,c.job_type,to_char(c.created_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD') AS hired_on,
      w.name AS worker_name,e.name AS employer_name
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
    WHERE EXISTS (SELECT 1 FROM hr_job_order_candidates cand WHERE cand.case_id=c.id AND cand.status='passed')
    ORDER BY c.created_at, c.id LIMIT ${HIRED_CASE_LIMIT}`)).rows || [];
  const ids = cases.map(item => Number(item.id));
  const fees = ids.length ? (await db.query(`SELECT ${COLUMNS} FROM hr_case_fees WHERE case_id = ANY($1::bigint[]) ORDER BY id`, [ids])).rows || [] : [];
  return { status: 200, body: assembleMonthlyFeeReport({ cases, fees, month }) };
}


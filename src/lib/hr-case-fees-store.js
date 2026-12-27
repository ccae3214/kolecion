// Case-fee DB operations (admin-only). Rules/pure helpers live in hr-case-fees.js.
import { migrateOnce } from './migrate-once.js';
import { assembleMonthlyFeeReport, assembleMyPayments, CASE_FEE_ERRORS, CASE_FEE_LABELS, caseFeeDueMessage, defaultFeePlan, feeReminderPhase, formatFeeAmount, isAdminPrincipal, normalizeFeeBatchInput, normalizeFeeInput, normalizeFeeMonth, normalizeFeeVoidInput, reconcileCaseAccounts } from './hr-case-fees.js';
import { notifyMembersWeb } from './hr-web-notify.js';

const fail = (status, code) => ({ status, body: { error: CASE_FEE_ERRORS[code] || code, code } });

// 操作紀錄的逐筆明細：摘要說「更新 5 筆」時，管理員要能展開看到是哪 5 筆、改了什麼。
// 欄位名稱直接用中文，與本身也是中文的系統管理員操作紀錄一致。
const AUDIT_FEE_COLUMNS = `id,case_label,fee_type,payer,amount,status,to_char(paid_on,'YYYY-MM-DD') AS paid_on,to_char(due_on,'YYYY-MM-DD') AS due_on,note,void_reason`;
const feeName = type => CASE_FEE_LABELS.zh[type] || type || '費用';
const auditLabel = row => `${row.case_label || ''} · ${feeName(row.fee_type)}`.trim();
const paymentFields = row => ({
  費目: feeName(row.fee_type),
  付款人: row.payer === 'employer' ? '雇主' : '工作者',
  金額: formatFeeAmount(row.amount, row.fee_type),
  收款狀態: row.status === 'paid' ? '已收' : '未收',
  收款日: row.paid_on || '—',
  到期日: row.due_on || '—',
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
  // 到期日（第四輪第 13 項）：管理員設定、付款人唯讀可見、到期提醒付款人。
  await db.query('ALTER TABLE hr_case_fees ADD COLUMN IF NOT EXISTS due_on DATE');
  await db.query(`CREATE TABLE IF NOT EXISTS hr_case_fee_reminder_log (
    fee_id BIGINT NOT NULL REFERENCES hr_case_fees(id) ON DELETE CASCADE,
    phase TEXT NOT NULL, due_on DATE NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (fee_id, phase, due_on)
  )`);
}

const COLUMNS = `id,case_id,case_label,fee_type,payer,amount::float8 AS amount,status,to_char(paid_on,'YYYY-MM-DD') AS paid_on,to_char(due_on,'YYYY-MM-DD') AS due_on,note,created_by,created_at,voided_at,voided_by,void_reason`;

async function caseRow(db, caseId) {
  const id = Number(caseId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return (await db.query('SELECT id,case_number,job_type,medical_status FROM hr_cases WHERE id=$1', [id])).rows?.[0] || null;
}

// 預設費用先查再插的競態：兩個請求同時跑會各查到「還沒有」而重複建。
// 不能加 (case_id, fee_type) UNIQUE——手動新增同案同費目多筆是允許的
// （createCaseFees 不擋）。改在這條路徑上鎖：同案件的 ensure 序列化，
// 第二個進來時查得到第一個建的（含 voided，不復活作廢費目）。
const DEFAULT_FEES_LOCK_CLASS = 727005; // 與其他 advisory lock 727001-727004 錯開

async function ensureDefaultCaseFees(db, found, actor) {
  // db 是 pool 時開自己的交易讓 xact lock 生效；db 是 client 時呼叫端已在交易內。
  if (db && typeof db.connect === 'function' && db.totalCount !== undefined) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await ensureDefaultCaseFeesLocked(client, found, actor);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }
  return ensureDefaultCaseFeesLocked(db, found, actor);
}

async function ensureDefaultCaseFeesLocked(db, found, actor) {
  await db.query('SELECT pg_advisory_xact_lock($1, $2)', [DEFAULT_FEES_LOCK_CLASS, Number(found.id)]);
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
  const inserted = await db.query(`INSERT INTO hr_case_fees(case_id,case_label,fee_type,payer,amount,note,due_on,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${AUDIT_FEE_COLUMNS}`,
    [found.id, label, v.feeType, v.payer, v.amount, v.note || '', v.dueOn || null, actor]);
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
  if (v.dueOn !== undefined) push('due_on', v.dueOn);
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


// ---- 付款人唯讀檢視（第四輪第 13 項）----
// 工作者／雇主只看自己案件、自己應付（payer=角色）的費用；作廢不列、
// 備註與建立者不下（內部欄位）。回 { fees, payments }：payments 是
// 「我付過的費用」彙整（工作者含訓練繳費、雇主含訂金）。
export async function listMyCaseFees(db, principal) {
  // 費用只給系統管理員看：付款人唯讀檢視已移除，非管理員一律 403、不回任何費用資料。
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const role = principal?.role;
  if (role !== 'worker' && role !== 'employer') return fail(403, 'forbidden');
  const ownerId = Number(role === 'worker' ? principal.worker_id : principal.employer_id);
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0) return { status: 200, body: { fees: [], payments: [] } };
  const ownerColumn = role === 'worker' ? 'c.worker_id' : 'c.employer_id';
  const fees = (await db.query(`SELECT f.id,f.case_id,c.case_number,f.fee_type,f.payer,f.amount::float8 AS amount,f.status,
      to_char(f.paid_on,'YYYY-MM-DD') AS paid_on,to_char(f.due_on,'YYYY-MM-DD') AS due_on
    FROM hr_case_fees f JOIN hr_cases c ON c.id=f.case_id
    WHERE ${ownerColumn}=$1 AND f.payer=$2 AND f.voided_at IS NULL
    ORDER BY (f.status='paid'), f.due_on NULLS LAST, f.id`, [ownerId, role])).rows || [];
  let trainingPayments = [];
  let deposits = [];
  if (role === 'worker') {
    try {
      trainingPayments = (await db.query(`SELECT e.payment_status,e.amount_paid::float8 AS amount_paid,e.payment_currency,
          to_char(e.paid_date,'YYYY-MM-DD') AS paid_date,cl.name AS class_name,co.name AS course_name
        FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id
        WHERE e.worker_id=$1 AND e.payment_status IN ('paid','partial')`, [ownerId])).rows || [];
    } catch { trainingPayments = []; } // 訓練中心資料表未建立
  } else {
    deposits = (await db.query(`SELECT cand.case_id,c.case_number,cand.deposit_amount,
        to_char(cand.deposit_paid_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD') AS deposit_paid_at
      FROM hr_job_order_candidates cand
      JOIN hr_job_order_routes r ON r.id=cand.route_id
      JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
      JOIN hr_job_orders o ON o.id=oa.job_order_id
      LEFT JOIN hr_cases c ON c.id=cand.case_id
      WHERE o.employer_id=$1 AND cand.deposit_amount IS NOT NULL AND cand.deposit_paid_at IS NOT NULL`, [ownerId])).rows || [];
  }
  return { status: 200, body: { fees, payments: assembleMyPayments({ caseFees: fees, trainingPayments, deposits }) } };
}

// ---- 三帳對帳（管理員）：以 case_id 並排訂金／案件費用／訓練繳費 ----
// 訓練繳費在 enrollment 沒有 case_id，以案件 worker 對應；中文訓練費雙記
// 只標記提示（possibleDoubleRecord），不自動合併（業務未確認）。
export async function caseAccountReconciliation(db, principal, caseId) {
  if (!isAdminPrincipal(principal)) return fail(403, 'forbidden');
  const found = (await db.query(`SELECT c.id,c.case_number,c.job_type,c.worker_id,w.name AS worker_name,e.name AS employer_name
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
    WHERE c.id=$1`, [Number(caseId) || 0])).rows?.[0];
  if (!found) return fail(404, 'bad_case');
  const fees = (await db.query(`SELECT ${COLUMNS} FROM hr_case_fees WHERE case_id=$1 ORDER BY id`, [found.id])).rows || [];
  const deposits = (await db.query(`SELECT case_id,deposit_amount,
      to_char(deposit_paid_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD') AS deposit_paid_at
    FROM hr_job_order_candidates WHERE case_id=$1`, [found.id])).rows || [];
  let trainingPayments = [];
  try {
    trainingPayments = (await db.query(`SELECT e.payment_status,e.amount_paid::float8 AS amount_paid,e.payment_currency,
        to_char(e.paid_date,'YYYY-MM-DD') AS paid_date,cl.name AS class_name,co.name AS course_name,
        co.fee::float8 AS course_fee,co.currency AS course_currency,ctr.display_name AS center_name
      FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
      JOIN hr_tc_courses co ON co.id=cl.course_id JOIN hr_members ctr ON ctr.id=cl.center_id
      WHERE e.worker_id=$1`, [found.worker_id])).rows || [];
  } catch { trainingPayments = []; }
  return { status: 200, body: { case: found, ...reconcileCaseAccounts({ caseFees: fees, deposits, trainingPayments }),
    trainingEnrollments: trainingPayments } };
}

// ---- 到期催收（排程）：到期前 7 天與逾期各提醒付款人一次 ----
// claim-then-send 與到期提醒同一套：先寫 log 再送，0 人送達刪 log 下次再試。
// 到期日被改動時 due_on 不同、視為新提醒可再送。
export async function sendDueCaseFeeReminders(db, { today, notify = notifyMembersWeb } = {}) {
  await ensureCaseFeeSchema(db);
  const rows = (await db.query(`SELECT f.id,f.fee_type,f.payer,f.amount::float8 AS amount,f.status,
      to_char(f.due_on,'YYYY-MM-DD') AS due_on,c.case_number,c.worker_id,c.employer_id
    FROM hr_case_fees f JOIN hr_cases c ON c.id=f.case_id
    WHERE f.voided_at IS NULL AND f.status<>'paid' AND f.due_on IS NOT NULL
      AND f.due_on <= $1::date + 7
    ORDER BY f.due_on, f.id LIMIT 500`, [today])).rows || [];
  let sent = 0;
  for (const fee of rows) {
    const phase = feeReminderPhase(fee, today);
    if (!phase) continue;
    const claimed = (await db.query(`INSERT INTO hr_case_fee_reminder_log(fee_id,phase,due_on)
      VALUES($1,$2,$3::date) ON CONFLICT DO NOTHING RETURNING fee_id`, [fee.id, phase, fee.due_on])).rows || [];
    if (!claimed.length) continue;
    // 費用只給系統管理員看：到期提醒只送管理員，不再催收付款人。
    const recipients = (await db.query(
      `SELECT id,line_user_id,email,role FROM hr_members WHERE active=TRUE AND role='admin'`)).rows || [];
    const daysLeft = Math.round((Date.parse(`${fee.due_on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    const delivered = recipients.length ? await notify(recipients,
      language => caseFeeDueMessage(language, { feeType: fee.fee_type, amount: fee.amount, dueOn: fee.due_on, daysLeft, caseNumber: fee.case_number || '' }),
      { tag: 'hr-case-fee-due', url: '/hr' }) : 0;
    if (!delivered) {
      await db.query('DELETE FROM hr_case_fee_reminder_log WHERE fee_id=$1 AND phase=$2 AND due_on=$3::date', [fee.id, phase, fee.due_on]);
    }
    sent += delivered;
  }
  return { sent };
}

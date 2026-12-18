import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAdminAction } from '@/lib/hr-audit';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { adminAgencyContext } from '@/lib/hr-admin-agency-delegation';
import { detectContentType, documentKey } from '@/lib/hr-employer-documents';
import { requestIsSameOrigin } from '@/lib/request-origin';
import {
  RECORD_ERRORS, RECORD_FILE_MAX_SIZE, RECORD_KINDS, RECORD_LIMIT_PER_AGENCY, RECORD_LIST_COLUMNS, canCreateAgencyRecords, canDeleteRecord, canManageAgencyRecords,
  canViewAgencyRecords, ensureAgencyRecordsSchema, listAgencyRecords, normalizeRecordInput, resolveRecordSubjects, resolveRecordsAgencyId, retainUntil,
} from '@/lib/hr-agency-records';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 台灣仲介的法定留存紀錄（契約、收據、曠職／行蹤不明通報、招募許可文件）。
//   GET    ?agencyId=（系統管理者才需要帶）&kind=   → { rows, canManage }
//   POST   multipart：payload（JSON 字串）＋ file（選填，PDF／JPG／PNG，10 MB 內）
//   PATCH  { id, reason }                          → 作廢（保留紀錄）
//   DELETE ?id=                                    → 只有保存期限（5 年）屆滿後才能刪除

const fail = (code, status) => NextResponse.json({ error: RECORD_ERRORS[code] || code, code }, { status });
const actorName = (session, principal) => String(principal.name || session.user?.name || session.user?.email || 'LINE 登入').slice(0, 254);

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensureAgencyRecordsSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function context() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  if (principal?.role !== 'admin' && !(principal?.role === 'agency' && principal.agency_type === 'taiwan')) return { error: fail('forbidden', 403) };
  return { session, principal };
}

async function audit({ principal, session, action, row, zh, en, agencyId }) {
  if (principal.role === 'admin') {
    const agencyRow = (await pool.query('SELECT id,name,agency_type FROM hr_agencies WHERE id=$1', [agencyId || row.agency_id])).rows?.[0];
    const context = adminAgencyContext(agencyRow, 'taiwan');
    await recordAdminAction({ principal, session, action: action === 'delete' ? '刪除' : action === 'update' ? '更新' : '新增', type: 'agency-record', id: row.id, name: row.subject_label || '', phrase: zh,
      agency: context?.type === 'taiwan' ? { ...context, action, zh, en } : null });
  } else {
    await recordAgencyAction({ principal, session, action, type: 'agency-record', id: row.id, name: row.subject_label || '', zh, en });
  }
}

export async function GET(request) {
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { principal } = ctx;
    const params = new URL(request.url).searchParams;
    const agencyId = resolveRecordsAgencyId(principal, params.get('agencyId'));
    if (!agencyId) return fail('agency_required', 400);
    if (!canViewAgencyRecords(principal, agencyId)) return fail('forbidden', 403);
    const kind = params.get('kind') || '';
    if (kind && !RECORD_KINDS[kind]) return fail('kind_invalid', 400);
    return NextResponse.json({ rows: await listAgencyRecords(pool, agencyId, kind), canManage: canManageAgencyRecords(principal, agencyId) });
  } catch (error) {
    console.error('hr_agency_records_read_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '無法讀取紀錄，請稍後再試。', code: 'server' }, { status: 500 });
  }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  let form;
  try { form = await request.formData(); } catch { return fail('bad_body', 400); }
  let payload;
  try { payload = JSON.parse(String(form.get('payload') || '')); } catch { return fail('bad_body', 400); }
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { session, principal } = ctx;
    const agencyId = resolveRecordsAgencyId(principal, payload?.agencyId);
    if (!agencyId) return fail('agency_required', 400);
    if (!canCreateAgencyRecords(principal, agencyId)) return fail('forbidden', 403);
    const parsed = normalizeRecordInput(payload);
    if (parsed.error) return fail(parsed.error, 400);
    const value = parsed.value;
    const count = Number((await pool.query('SELECT count(*)::int AS n FROM hr_agency_records WHERE agency_id=$1', [agencyId])).rows?.[0]?.n || 0);
    if (count >= RECORD_LIMIT_PER_AGENCY) return fail('limit', 409);
    const subjects = await resolveRecordSubjects(pool, agencyId, value);
    if (subjects.error) return fail(subjects.error, 403);

    // 附件（選填）：用和其他文件相同的 AES-256-GCM 加密存放。
    let file = { filename: null, contentType: null, size: null, sha256: null, iv: null, authTag: null, encrypted: null };
    const upload = form.get('file');
    if (upload && typeof upload.arrayBuffer === 'function' && upload.size > 0) {
      const key = documentKey();
      if (!key) return fail('no_key', 503);
      if (upload.size > RECORD_FILE_MAX_SIZE) return fail('bad_size', 400);
      const plain = Buffer.from(await upload.arrayBuffer());
      const contentType = detectContentType(plain);
      if (!contentType) return fail('bad_format', 415);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
      file = { filename: String(upload.name || '文件').trim().slice(0, 180).replace(/[\\/\x00-\x1f]/g, '_') || '文件', contentType, size: plain.length,
        sha256: createHash('sha256').update(plain).digest('hex'), iv, authTag: cipher.getAuthTag(), encrypted };
    }

    const inserted = await pool.query(`INSERT INTO hr_agency_records(agency_id,kind,record_date,employer_id,worker_id,case_id,job_order_id,subject_label,data,note,
        original_filename,content_type,size_bytes,sha256,iv,auth_tag,encrypted_data,retain_until,created_by)
      VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18::date,$19) RETURNING id`,
    [agencyId, value.kind, value.recordDate, value.employerId, value.workerId, value.caseId, value.jobOrderId, subjects.label, JSON.stringify(value.data), value.note,
      file.filename, file.contentType, file.size, file.sha256, file.iv, file.authTag, file.encrypted, retainUntil(value.recordDate), actorName(session, principal)]);
    const row = { id: inserted.rows[0].id, subject_label: subjects.label };
    const kindLabel = RECORD_KINDS[value.kind];
    await audit({ principal, session, action: 'create', agencyId, row, zh: `新增了${kindLabel.zh}紀錄「${subjects.label}」`, en: `Added ${kindLabel.en} record "${subjects.label}"` });
    return NextResponse.json({ ok: true, id: row.id }, { status: 201 });
  } catch (error) {
    console.error('hr_agency_record_create_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '儲存失敗，請稍後再試。', code: 'server' }, { status: 500 });
  }
}

async function loadRecord(id, principal, agencyIdHint) {
  const row = (await pool.query(`SELECT ${RECORD_LIST_COLUMNS} FROM hr_agency_records WHERE id=$1`, [id])).rows?.[0];
  if (!row) return { error: fail('not_found', 404) };
  if (principal.role !== 'admin' && Number(row.agency_id) !== Number(agencyIdHint)) return { error: fail('not_found', 404) };
  return { row };
}

export async function PATCH(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  let body;
  try { body = await request.json(); } catch { return fail('bad_body', 400); }
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { session, principal } = ctx;
    if (!/^\d+$/.test(String(body?.id ?? ''))) return fail('not_found', 404);
    const found = await loadRecord(Number(body.id), principal, principal.agency_id);
    if (found.error) return found.error;
    const { row } = found;
    if (!canManageAgencyRecords(principal, row.agency_id)) return fail('forbidden', 403);
    if (row.voided_at) return fail('already_voided', 409);
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (!reason) return fail('reason_required', 400);
    await pool.query('UPDATE hr_agency_records SET voided_at=NOW(), voided_by=$2, void_reason=$3 WHERE id=$1', [row.id, actorName(session, principal), reason]);
    await audit({ principal, session, action: 'update', agencyId: row.agency_id, row, zh: `作廢了${RECORD_KINDS[row.kind].zh}紀錄「${row.subject_label}」（${reason}）`, en: `Voided ${RECORD_KINDS[row.kind].en} record "${row.subject_label}" (${reason})` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('hr_agency_record_void_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '作廢失敗，請稍後再試。', code: 'server' }, { status: 500 });
  }
}

export async function DELETE(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: 'Invalid request origin', code: 'origin' }, { status: 403 });
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { session, principal } = ctx;
    const id = new URL(request.url).searchParams.get('id');
    if (!/^\d+$/.test(id || '')) return fail('not_found', 404);
    const found = await loadRecord(Number(id), principal, principal.agency_id);
    if (found.error) return found.error;
    const { row } = found;
    if (!canManageAgencyRecords(principal, row.agency_id)) return fail('forbidden', 403);
    if (!canDeleteRecord(row)) return fail('retention', 409);
    await pool.query('DELETE FROM hr_agency_records WHERE id=$1', [row.id]);
    await audit({ principal, session, action: 'delete', agencyId: row.agency_id, row, zh: `刪除了已屆保存期限的${RECORD_KINDS[row.kind].zh}紀錄「${row.subject_label}」`, en: `Deleted ${RECORD_KINDS[row.kind].en} record "${row.subject_label}" after its retention period` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('hr_agency_record_delete_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '刪除失敗，請稍後再試。', code: 'server' }, { status: 500 });
  }
}

import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { migrateOnce } from './migrate-once.js';
import {
  EMPLOYER_LOG_PAGE_SIZE, describeEmployerLogin, describeEmployerOperation, isEmployerRelatedType, shapeEmployerLogRow,
} from './hr-employer-log-core.js';

// 雇主會員的活動紀錄（資料庫的部分）。誰能看、怎麼描述操作在 hr-employer-log-core.js。
// 紀錄失敗只會寫 log，不會影響原本的操作；紀錄只新增、不提供修改或刪除的介面。
// employer_id 刻意不設外鍵：雇主資料被刪除後，紀錄仍然保留。

export function ensureEmployerLogSchema() {
  return migrateOnce('employer-log', async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_employer_activity_log (
      id BIGSERIAL PRIMARY KEY,
      employer_id BIGINT NOT NULL,
      employer_name TEXT NOT NULL DEFAULT '',
      actor_member_id BIGINT,
      actor_name TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_name TEXT NOT NULL DEFAULT '',
      summary_zh TEXT NOT NULL,
      summary_en TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_employer_activity_log_employer ON hr_employer_activity_log(employer_id, id DESC)');
  });
}

const ACTOR_ROLES = new Set(['employer', 'agency', 'admin']);
const idOf = value => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null; };
const one = async (sql, params) => (await query(sql, params))[0] || null;

// 寫入一筆雇主活動紀錄。entry: { action, zh, en }；失敗只記 log。
export async function recordEmployerLog({ employerId, employerName = '', principal = null, session = null, entry, targetType = '', targetName = '' }) {
  try {
    const id = idOf(employerId);
    if (!id || !entry?.action || !entry?.zh) return;
    const role = ACTOR_ROLES.has(principal?.role) ? principal.role : 'system';
    const actorName = role === 'system' ? '' : String(principal?.name || session?.user?.name || session?.user?.email || '').slice(0, 160);
    await ensureEmployerLogSchema();
    await pool.query(
      `INSERT INTO hr_employer_activity_log(employer_id,employer_name,actor_member_id,actor_name,actor_role,action,target_type,target_name,summary_zh,summary_en)
       VALUES($1,COALESCE(NULLIF($2::text,''),(SELECT name FROM hr_employers WHERE id=$1),''),$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, String(employerName || '').slice(0, 160), role === 'system' ? null : idOf(principal?.id), actorName, role, String(entry.action).slice(0, 40),
        String(targetType || '').slice(0, 60), String(targetName || '').slice(0, 200), String(entry.zh).slice(0, 500), String(entry.en || '').slice(0, 500)],
    );
  } catch (error) { console.error('hr_employer_log_write_failed', error?.name || 'Error'); }
}

// 雇主會員登入時記一筆（只記雇主會員；失敗不影響登入）。
export async function recordEmployerLogin({ email, lineUserId }) {
  try {
    const mail = String(email || '').trim().toLowerCase();
    const line = String(lineUserId || '');
    if (!mail && !line) return;
    const member = await one(`SELECT m.id, m.display_name, m.employer_id FROM hr_members m
      WHERE m.active=TRUE AND m.role='employer' AND m.employer_id IS NOT NULL
        AND (($1 <> '' AND lower(m.email)=$1) OR ($2 <> '' AND m.line_user_id=$2)) LIMIT 1`, [mail, line]);
    if (!member) return;
    await recordEmployerLog({ employerId: member.employer_id, principal: { role: 'employer', id: member.id, name: member.display_name }, entry: describeEmployerLogin(), targetType: 'login' });
  } catch (error) { console.error('hr_employer_log_login_failed', error?.name || 'Error'); }
}

const EMPLOYER_OF_ORDER = `SELECT e.id AS employer_id, e.name AS employer_name`;

// 找出「這個操作是針對哪一位雇主」。要在 handler 執行前先查（刪除後就查不到名字了）。
// 建立類操作（雇主資料、需求單）在 handler 執行前還沒有資料，由 writeEmployerLog 操作後補查。
async function resolveEmployerTarget({ method, type, body, id, principal }) {
  try {
    const byEmployer = employerId => employerId ? one('SELECT id AS employer_id, name AS employer_name FROM hr_employers WHERE id=$1', [employerId]) : null;
    const byOrder = orderId => orderId ? one(`${EMPLOYER_OF_ORDER}, o.job_type AS item_name FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1`, [orderId]) : null;
    const withWorker = async (target, workerId) => {
      if (!target) return null;
      const worker = workerId ? await one('SELECT name FROM hr_workers WHERE id=$1', [workerId]) : null;
      return { ...target, item_name: worker?.name || '' };
    };
    switch (type) {
      case 'employer':
        return method === 'POST' ? null : await byEmployer(id);
      case 'job-order':
        if (method === 'POST') return principal?.role === 'employer' ? await byEmployer(idOf(principal.employer_id)) : await byEmployer(idOf(body.employerId));
        return await byOrder(id);
      case 'job-order-admin-create': return await byEmployer(idOf(body.employerId));
      case 'job-order-admin-update': case 'job-order-admin-status': case 'job-order-update': return await byOrder(id);
      case 'job-order-employer-cancel': return await byOrder(idOf(body.orderId));
      case 'job-order-admin-assignment': return await byOrder(idOf(body.jobOrderId));
      case 'job-order-admin-philippines-assignment': {
        const orderAgencyId = idOf(body.orderAgencyId);
        const row = orderAgencyId ? await one('SELECT job_order_id FROM hr_job_order_agencies WHERE id=$1', [orderAgencyId]) : null;
        return row ? await byOrder(row.job_order_id) : null;
      }
      case 'job-order-employer-candidate': return await withWorker(await byOrder(idOf(body.orderId)), idOf(body.workerId));
      case 'job-order-candidate': {
        const routeId = idOf(body.routeId);
        const row = routeId ? await one(`SELECT oa.job_order_id FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE r.id=$1`, [routeId]) : null;
        return row ? await withWorker(await byOrder(row.job_order_id), idOf(body.workerId)) : null;
      }
      case 'job-order-candidate-interview': case 'job-order-candidate-withdraw': case 'job-order-candidate-deposit': case 'job-order-employer-withdraw': {
        const candidateId = idOf(body.candidateId);
        if (!candidateId) return null;
        const row = await one(`SELECT oa.job_order_id, jc.worker_id FROM hr_job_order_candidates jc JOIN hr_job_order_routes r ON r.id=jc.route_id
          JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE jc.id=$1`, [candidateId]);
        return row ? await withWorker(await byOrder(row.job_order_id), row.worker_id) : null;
      }
      default: return null;
    }
  } catch { return null; }
}

// 在 handler 執行前呼叫：判斷這個請求是不是雇主相關的操作，是的話先查好對象。不相關就回傳 null。
export async function prepareEmployerLog(request, method) {
  let body = {}, type = '', id = null;
  if (method === 'DELETE') {
    const url = new URL(request.url);
    type = url.searchParams.get('type') || '';
    id = idOf(url.searchParams.get('id'));
    body = { purge: url.searchParams.get('purge') === '1' };
  } else {
    try { body = (await request.clone().json()) || {}; } catch { return null; }
    type = typeof body.type === 'string' ? body.type : '';
    id = method === 'POST' ? null : idOf(body.id);
  }
  if (!isEmployerRelatedType(type)) return null;
  const session = await auth();
  if (!session?.user) return null;
  const principal = await getHrPrincipal(session);
  if (!principal?.role) return null;
  const target = await resolveEmployerTarget({ method, type, body, id, principal });
  return { session, principal, method, type, body, id, target };
}

// handler 成功（2xx）之後呼叫：寫入紀錄。
export async function writeEmployerLog(ctx, response) {
  let target = ctx.target;
  let created = null;
  if (ctx.method === 'POST' && !target) {
    try { created = await response.clone().json(); } catch { created = null; }
    const createdId = idOf(created?.id);
    if (ctx.type === 'employer' && createdId) target = { employer_id: createdId, employer_name: String(created?.name || ctx.body.name || ''), item_name: '' };
    else if (ctx.type === 'job-order' && createdId) {
      target = await one('SELECT e.id AS employer_id, e.name AS employer_name, o.job_type AS item_name FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1', [createdId]).catch(() => null);
    }
  }
  if (!target?.employer_id) return;
  const onBehalf = ctx.principal.role !== 'employer';
  const entry = describeEmployerOperation({ method: ctx.method, type: ctx.type, body: ctx.body, name: target.item_name || '', onBehalf });
  if (!entry) return;
  await recordEmployerLog({ employerId: target.employer_id, employerName: target.employer_name || '', principal: ctx.principal, session: ctx.session, entry, targetType: ctx.type, targetName: target.item_name || '' });
}

// 讀取活動紀錄。scope: { employerId }：有值 → 只看這位雇主；沒有 → 全部（系統管理者）。
// 範圍一律由呼叫端依登入者決定，不直接接受前端傳入。
export async function readEmployerLog({ employerId = null, q = '', beforeId = null, limit = EMPLOYER_LOG_PAGE_SIZE, viewerRole }) {
  await ensureEmployerLogSchema();
  const params = [];
  const where = [];
  if (employerId) { params.push(employerId); where.push(`employer_id=$${params.length}`); }
  if (beforeId) { params.push(beforeId); where.push(`id<$${params.length}`); }
  if (q) { params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(summary_zh ILIKE $${params.length} OR summary_en ILIKE $${params.length} OR employer_name ILIKE $${params.length} OR actor_name ILIKE $${params.length})`); }
  params.push(limit + 1);
  const rows = await query(
    `SELECT id,employer_id,employer_name,actor_role,actor_name,action,summary_zh,summary_en,created_at
     FROM hr_employer_activity_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT $${params.length}`, params);
  return { rows: rows.slice(0, limit).map(row => shapeEmployerLogRow(row, viewerRole)), hasMore: rows.length > limit };
}

// 系統管理者在畫面上可選的雇主清單。
export async function listLoggableEmployers() {
  return query('SELECT id, name FROM hr_employers ORDER BY name LIMIT 1000');
}

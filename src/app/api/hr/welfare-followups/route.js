import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { adminAgencyContext } from '@/lib/hr-admin-agency-delegation';
import { recordAdminAction } from '@/lib/hr-audit';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { canAdminFollowups, canUseFollowups, ensureFollowupSchema, listDeployedWorkers, listFollowups, normalizeFollowup, quarterRange, quarterlyCsv, requestedAgencyId } from '@/lib/hr-welfare-followups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 菲律賓仲介的在台工作者追蹤紀錄。仲介只能看到自己機構的資料（agency_id 一律取自登入者）。
// 系統管理員要用 agencyId 指定是哪一間菲律賓仲介（GET ?agencyId= / POST body.agencyId）。
//   GET                    → { workers, rows }
//   GET ?quarter=2026-Q4   → CSV 下載
//   POST JSON              → 新增一筆
const fail = (code, status) => NextResponse.json({ error: code, code }, { status });

async function context(agencyParam) {
  const session = await auth();
  if (!session?.user) return { error: fail('auth', 401) };
  await ensureSchema();
  await ensureFollowupSchema(pool);
  const principal = await getHrPrincipal(session);
  if (canUseFollowups(principal)) return { session, principal, agencyId: Number(principal.agency_id), asAdmin: false };
  if (!canAdminFollowups(principal)) return { error: fail('forbidden', 403) };
  const agencyId = requestedAgencyId(agencyParam);
  if (!agencyId) return { error: fail('agency_required', 400) };
  const agency = (await pool.query("SELECT id, name, agency_type FROM hr_agencies WHERE id=$1 AND agency_type='philippines'", [agencyId])).rows?.[0];
  if (!agency) return { error: fail('agency_not_found', 404) };
  return { session, principal, agencyId: Number(agency.id), agencyName: agency.name, agency: adminAgencyContext(agency, 'philippines'), asAdmin: true };
}

export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams;
    const ctx = await context(params.get('agencyId'));
    if (ctx.error) return ctx.error;
    const workers = await listDeployedWorkers(pool, ctx.agencyId);
    const quarter = params.get('quarter');
    if (quarter === null) return NextResponse.json({ workers, rows: await listFollowups(pool, ctx.agencyId) });
    const range = quarterRange(quarter);
    if (!range) return fail('bad_quarter', 400);
    const csv = quarterlyCsv({ quarter, workers, rows: await listFollowups(pool, ctx.agencyId, range) });
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="followups-${quarter}.csv"`, 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('hr_welfare_followups_read_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return fail('origin', 403);
  let body;
  try { body = await request.json(); } catch { return fail('bad_body', 400); }
  try {
    const ctx = await context(body?.agencyId);
    if (ctx.error) return ctx.error;
    const { session, principal, agencyId } = ctx;
    const parsed = normalizeFollowup(body || {});
    if (parsed.error) return fail(parsed.error, 400);
    const value = parsed.value;
    const inserted = await pool.query(`INSERT INTO hr_welfare_followups(agency_id,worker_id,worker_name,contact_date,contact_type,status,note,created_by)
      SELECT $1,w.id,w.name,$3::date,$4,$5,$6,$7 FROM hr_workers w WHERE w.id=$2 AND w.agency_id=$1 RETURNING id, worker_name`,
    [agencyId, value.workerId, value.contactDate, value.contactType, value.status, value.note, String(principal.name || session.user.name || session.user.email || 'LINE').slice(0, 254)]);
    const row = inserted.rows?.[0];
    if (!row) return fail('forbidden', 403);
    if (ctx.asAdmin) {
      await recordAdminAction({ principal, session, action: '新增', type: 'welfare-followup', id: row.id, name: row.worker_name,
        phrase: `新增了工作者「${row.worker_name}」的追蹤紀錄`,
        agency: ctx.agency ? { ...ctx.agency, action: 'create', zh: `新增了工作者「${row.worker_name}」的追蹤紀錄`, en: `Added a follow-up record for worker "${row.worker_name}"` } : null });
    } else {
      await recordAgencyAction({ principal, session, action: 'create', type: 'welfare-followup', id: row.id, name: row.worker_name,
        zh: `新增了工作者「${row.worker_name}」的追蹤紀錄`, en: `Added a follow-up record for worker "${row.worker_name}"` });
    }
    return NextResponse.json({ ok: true, id: row.id }, { status: 201 });
  } catch (error) {
    console.error('hr_welfare_followup_create_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

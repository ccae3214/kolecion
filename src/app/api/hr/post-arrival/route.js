import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAdminAction } from '@/lib/hr-audit';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { resolveDelegatedAgency } from '@/lib/hr-admin-agency-delegation-store';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { PLACEMENT_ERRORS, placementActor, taipeiToday } from '@/lib/hr-placement';
import { endPlacement, ensurePlacementSchema, listPlacements, recordNotice, reopenPlacement, savePermit } from '@/lib/hr-placement-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 在台工作者管理（台灣仲介與系統管理者）。
//   GET    → { placements, summary, canManage }
//   POST   { type: 'permit', caseId, permitEndOn?, renewalStatus? }   設定聘僱許可到期日與續聘進度
//   POST   { type: 'end', caseId, status, endedOn, note? }            登記在台聘僱結束（轉換雇主／終止聘僱／失聯／期滿返國）
//   POST   { type: 'notice', caseId, noticeSentOn? }                  登記已書面通報（就業服務法第 56 條）
//   PATCH  { type: 'reopen', caseId, reason }                         登記錯誤時改回在職（原因寫進操作紀錄）
// 這裡只做記錄與提醒，不代為通報。

const fail = (code, status) => NextResponse.json({ error: PLACEMENT_ERRORS[code] || code, code }, { status });
const actorName = (session, principal) => String(principal.name || session.user?.name || session.user?.email || 'LINE 登入').slice(0, 254);

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensurePlacementSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function context(requestedAgencyId = null) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  if (!placementActor(principal, requestedAgencyId)) return { error: fail('forbidden', 403) };
  let agency = null;
  if (principal.role === 'admin' && requestedAgencyId) {
    agency = await resolveDelegatedAgency(pool, principal, requestedAgencyId, 'taiwan');
    if (!agency) return { error: fail('case_not_found', 404) };
  }
  return { session, principal, agency };
}

// 操作紀錄：管理者寫系統管理員操作紀錄，台灣仲介成員寫仲介操作紀錄。失敗只記 log，不影響操作。
async function audit({ principal, session, agency, action, row, zh, en }) {
  const name = row.case_label || '';
  if (principal.role === 'admin') {
    await recordAdminAction({ principal, session, action: action === 'create' ? '新增' : '更新', type: 'placement', id: row.case_id, name, phrase: zh,
      agency: agency ? { ...agency, action, zh, en } : null });
  } else {
    await recordAgencyAction({ principal, session, action, type: 'placement', id: row.case_id, name, zh, en });
  }
}

const END_ZH = { transferred: '轉換雇主', terminated: '終止聘僱', absconded: '失聯', completed: '期滿返國' };
const END_EN = { transferred: 'employer transfer', terminated: 'employment terminated', absconded: 'absconded', completed: 'contract completed' };
const RENEWAL_ZH = { pending: '尚未處理', filed: '已送件', approved: '已核准', declined: '不續聘' };
const RENEWAL_EN = { pending: 'not started', filed: 'filed', approved: 'approved', declined: 'not renewing' };

export async function GET(request) {
  try {
    const agencyId = new URL(request.url).searchParams.get('agencyId');
    const ctx = await context(agencyId);
    if (ctx.error) return ctx.error;
    const result = await listPlacements(pool, ctx.principal, taipeiToday(), ctx.agency?.id || null);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('hr_placement_read_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

async function readBody(request) {
  try { return await request.json(); } catch { return null; }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await readBody(request);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context(body.agencyId);
    if (ctx.error) return ctx.error;
    const { session, principal, agency } = ctx;
    const who = actorName(session, principal);
    if (body.type === 'permit') {
      const result = await savePermit(pool, principal, body, who, agency?.id || null);
      if (result.status === 200) {
        const row = result.body;
        const date = row.permit_end_on || '—';
        await audit({ principal, session, agency, action: 'update', row,
          zh: `更新了「${row.case_label}」的聘僱許可到期日（${date}）與續聘進度（${RENEWAL_ZH[row.renewal_status]}）`,
          en: `Updated the permit expiry date (${date}) and renewal status (${RENEWAL_EN[row.renewal_status]}) for "${row.case_label}"` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'end') {
      const result = await endPlacement(pool, principal, body, who, agency?.id || null);
      if (result.status === 201) {
        const row = result.body;
        await audit({ principal, session, agency, action: 'update', row,
          zh: `登記了「${row.case_label}」在台聘僱結束：${END_ZH[row.placement_status]}（${row.ended_on}）`,
          en: `Recorded the end of employment in Taiwan for "${row.case_label}": ${END_EN[row.placement_status]} (${row.ended_on})` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'notice') {
      const result = await recordNotice(pool, principal, body, who, agency?.id || null);
      if (result.status === 200) {
        const row = result.body;
        await audit({ principal, session, agency, action: 'update', row,
          zh: `登記了「${row.case_label}」已書面通報（${row.notice_sent_on}）`,
          en: `Recorded that the written notice for "${row.case_label}" was sent (${row.notice_sent_on})` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    return fail('bad_action', 400);
  } catch (error) {
    console.error('hr_placement_write_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

export async function PATCH(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await readBody(request);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context(body.agencyId);
    if (ctx.error) return ctx.error;
    const { session, principal, agency } = ctx;
    const who = actorName(session, principal);
    if (body.type === 'reopen') {
      const result = await reopenPlacement(pool, principal, body, who, agency?.id || null);
      if (result.status === 200) {
        const row = result.body;
        await audit({ principal, session, agency, action: 'update', row,
          zh: `將「${row.case_label}」由「${END_ZH[row.previous_status]}」改回在職，原因：${row.reason}`,
          en: `Reopened "${row.case_label}" from "${END_EN[row.previous_status]}" back to active. Reason: ${row.reason}` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    return fail('bad_action', 400);
  } catch (error) {
    console.error('hr_placement_write_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

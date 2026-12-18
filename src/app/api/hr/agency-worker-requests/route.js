import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { recordAdminAction } from '@/lib/hr-audit';
import { resolveDelegatedAgency } from '@/lib/hr-admin-agency-delegation-store';
import { notifyMemberApproved, syncLineRichMenu } from '@/lib/hr-line-bot';
import { notifyApplicationRejected, notifyMemberApprovedByEmail } from '@/lib/hr-member-notices';
import { WORKER_REQUEST_ERRORS, canAdminReviewWorkerRequests, canReviewWorkerRequests, normalizeWorkerRequestAction } from '@/lib/hr-agency-worker-requests';
import { approveWorkerRequest, listPendingWorkerRequests, rejectWorkerRequest } from '@/lib/hr-agency-worker-requests-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 菲律賓仲介審核選了自己仲介的新進工作者；系統管理者可在管理後台用 ?agencyId=／body.agencyId 代辦。
//   GET ?agencyId=（管理者）   → { rows: [{ id, name, email, login, createdAt }] }
//   POST { id, action: 'approve' | 'reject', agencyId? } → { ok: true, action }

const fail = (code, status) => NextResponse.json({ error: WORKER_REQUEST_ERRORS[code] || code, code }, { status });
const logFailure = (label, error) => console.error(label, String(error?.message || error).slice(0, 120));

async function context(requestedAgencyId = null) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureSchema();
  const principal = await getHrPrincipal(session);
  if (canAdminReviewWorkerRequests(principal, requestedAgencyId)) {
    const agency = await resolveDelegatedAgency(pool, principal, requestedAgencyId, 'philippines');
    if (!agency) return { error: fail('forbidden', 403) };
    return { session, principal, agencyId: agency.id, agency, asAdmin: true };
  }
  if (!canReviewWorkerRequests(principal)) return { error: fail('forbidden', 403) };
  return { session, principal, agencyId: Number(principal.agency_id), agency: null, asAdmin: false };
}

// 系統管理者代辦時，系統管理員操作紀錄與該菲律賓仲介的操作紀錄都要寫明是「系統管理員代為處理」。
async function audit({ ctx, action, id, name, zh, en, after = null }) {
  if (ctx.asAdmin) {
    const agency = { ...ctx.agency, action, zh, en, ...(after ? { after } : {}) };
    await recordAdminAction({ principal: ctx.principal, session: ctx.session, action: action === 'approve' ? '核准' : '退回',
      type: 'worker-request', id, name, phrase: zh, agency, after });
  } else {
    await recordAgencyAction({ principal: ctx.principal, session: ctx.session, action, type: 'worker-request', id, name, zh, en, after });
  }
}

export async function GET(request) {
  try {
    const ctx = await context(new URL(request.url).searchParams.get('agencyId'));
    if (ctx.error) return ctx.error;
    return NextResponse.json({ rows: await listPendingWorkerRequests(pool, ctx.agencyId) });
  } catch (error) {
    logFailure('hr_worker_requests_list_failed', error);
    return NextResponse.json({ error: '無法讀取新進工作者申請。' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
    const body = await request.json().catch(() => null);
    const ctx = await context(body?.agencyId);
    if (ctx.error) return ctx.error;
    const { agencyId } = ctx;
    const parsed = normalizeWorkerRequestAction(body);
    if (parsed.error) return fail(parsed.error, 400);

    if (parsed.action === 'approve') {
      const result = await approveWorkerRequest(pool, { memberId: parsed.id, agencyId });
      if (result.error) return fail(result.error, result.error === 'not_found' ? 404 : 409);
      const { member, agency, workerId } = result;
      await audit({ ctx, action: 'approve', id: parsed.id, name: member.display_name,
        zh: `核准新進工作者「${member.display_name || ''}」`, en: `Approved new worker "${member.display_name || ''}"`, after: { workerId } });
      if (member.line_user_id) {
        syncLineRichMenu(member.line_user_id, { role: 'worker', agency_type: 'philippines' }).catch(error => logFailure('hr_worker_request_rich_menu_failed', error));
        notifyMemberApproved({ lineUserId: member.line_user_id, role: 'worker', agencyType: 'philippines', agencyName: agency.name }).catch(error => logFailure('hr_worker_request_approved_push_failed', error));
      } else if (member.email) {
        notifyMemberApprovedByEmail({ email: member.email, role: 'worker', agencyType: 'philippines', agencyName: agency.name }).catch(error => logFailure('hr_worker_request_approved_email_failed', error));
      }
      return NextResponse.json({ ok: true, action: 'approve', workerId });
    }

    const result = await rejectWorkerRequest(pool, { memberId: parsed.id, agencyId });
    if (result.error) return fail(result.error, 404);
    const { member } = result;
    await audit({ ctx, action: 'reject', id: parsed.id, name: member.display_name,
      zh: `退回新進工作者申請「${member.display_name || ''}」`, en: `Declined new worker request "${member.display_name || ''}"` });
    notifyApplicationRejected({ lineUserId: member.line_user_id, email: member.email, requestedRole: 'worker' }).catch(error => logFailure('hr_worker_request_rejected_notice_failed', error));
    return NextResponse.json({ ok: true, action: 'reject' });
  } catch (error) {
    logFailure('hr_worker_requests_review_failed', error);
    return NextResponse.json({ error: '操作失敗，請稍後再試。' }, { status: 500 });
  }
}

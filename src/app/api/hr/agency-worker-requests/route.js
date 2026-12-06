import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { notifyMemberApproved, syncLineRichMenu } from '@/lib/hr-line-bot';
import { notifyApplicationRejected, notifyMemberApprovedByEmail } from '@/lib/hr-member-notices';
import { WORKER_REQUEST_ERRORS, canReviewWorkerRequests, normalizeWorkerRequestAction } from '@/lib/hr-agency-worker-requests';
import { approveWorkerRequest, listPendingWorkerRequests, rejectWorkerRequest } from '@/lib/hr-agency-worker-requests-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 菲律賓仲介審核選了自己仲介的新進工作者。
//   GET                          → { rows: [{ id, name, email, login, createdAt }] }
//   POST { id, action: 'approve' | 'reject' } → { ok: true, action }

const fail = (code, status) => NextResponse.json({ error: WORKER_REQUEST_ERRORS[code] || code, code }, { status });
const logFailure = (label, error) => console.error(label, String(error?.message || error).slice(0, 120));

async function context() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureSchema();
  const principal = await getHrPrincipal(session);
  if (!canReviewWorkerRequests(principal)) return { error: fail('forbidden', 403) };
  return { session, principal };
}

export async function GET() {
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    return NextResponse.json({ rows: await listPendingWorkerRequests(pool, Number(ctx.principal.agency_id)) });
  } catch (error) {
    logFailure('hr_worker_requests_list_failed', error);
    return NextResponse.json({ error: '無法讀取新進工作者申請。' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { session, principal } = ctx;
    const parsed = normalizeWorkerRequestAction(await request.json().catch(() => null));
    if (parsed.error) return fail(parsed.error, 400);
    const agencyId = Number(principal.agency_id);

    if (parsed.action === 'approve') {
      const result = await approveWorkerRequest(pool, { memberId: parsed.id, agencyId });
      if (result.error) return fail(result.error, result.error === 'not_found' ? 404 : 409);
      const { member, agency, workerId } = result;
      await recordAgencyAction({ principal, session, action: 'approve', type: 'worker-request', id: parsed.id, name: member.display_name,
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
    await recordAgencyAction({ principal, session, action: 'reject', type: 'worker-request', id: parsed.id, name: member.display_name,
      zh: `退回新進工作者申請「${member.display_name || ''}」`, en: `Declined new worker request "${member.display_name || ''}"` });
    notifyApplicationRejected({ lineUserId: member.line_user_id, email: member.email, requestedRole: 'worker' }).catch(error => logFailure('hr_worker_request_rejected_notice_failed', error));
    return NextResponse.json({ ok: true, action: 'reject' });
  } catch (error) {
    logFailure('hr_worker_requests_review_failed', error);
    return NextResponse.json({ error: '操作失敗，請稍後再試。' }, { status: 500 });
  }
}

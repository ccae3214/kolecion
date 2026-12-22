import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAdminAction } from '@/lib/hr-audit';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { HIRE_REVERT_ERRORS, revertHire } from '@/lib/hr-hire-revert';
import { queueEventNotice } from '@/lib/hr-member-notices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 撤銷錄用（僅系統管理者）：POST { caseId } → 把由需求單面試錄用建立的案件退回媒合階段。規則見 hr-hire-revert.js。
const fail = (code, status) => NextResponse.json({ error: HIRE_REVERT_ERRORS[code], code }, { status });

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    if (principal?.role !== 'admin') return fail('forbidden', 403);
    const body = await request.json().catch(() => null);
    const result = await revertHire(pool, body?.caseId);
    if (result.status === 200) {
      const row = result.body;
      await recordAdminAction({ principal, session, action: '更新', type: 'case', id: row.caseId, name: row.caseNumber,
        phrase: `撤銷了案件「${row.caseNumber}」的錄用，工作者「${row.workerName}」退回需求單 #${row.orderId} 的媒合階段` });
      // 撤銷錄用通知四方（第 7 項）。
      queueEventNotice('hire_reverted', { workerId: row.workerId, employerId: row.employerId,
        twAgencyId: row.twAgencyId, phAgencyId: row.phAgencyId, excludeMemberId: principal.id || null,
        ref: `candidate:${row.candidateId}:hire-reverted:${row.caseId}`,
        detail: { who: row.workerName, employer: row.employerName } });
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('hr_hire_revert_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

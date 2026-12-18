import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { readAgencyAudit } from '@/lib/hr-agency-audit';
import { agencyAuditScope, normalizeAgencyAuditFilters } from '@/lib/hr-agency-audit-core';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 仲介機構的操作紀錄。該機構的仲介管理者只能讀取自己所屬機構；系統管理者可在管理後台用 ?agencyId= 明確指定機構，
// 用來查核「系統管理者代為操作」的紀錄。這個 API 沒有任何新增、修改、刪除的介面。
//   GET ?agencyId=系統管理者指定&actor=會員編號&q=關鍵字&before=上一頁最後一筆編號 → { rows, hasMore, actors }
export async function GET(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    const params = new URL(request.url).searchParams;
    const agencyId = agencyAuditScope(principal, params.get('agencyId'));
    if (!agencyId) {
      return NextResponse.json({ error: '只有該仲介機構的仲介管理者或系統管理者可以查看操作紀錄。', code: 'forbidden' }, { status: 403 });
    }
    const filters = normalizeAgencyAuditFilters(params);
    return NextResponse.json(await readAgencyAudit(agencyId, filters));
  } catch (error) {
    console.error('hr_agency_audit_read_failed', error?.name || 'Error');
    return NextResponse.json({ error: '讀取操作紀錄失敗，請稍後再試。', code: 'server' }, { status: 500 });
  }
}

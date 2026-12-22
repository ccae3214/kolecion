import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { ensureAuditSchema } from '@/lib/hr-audit';
import { buildAdminAuditQuery, normalizeAdminAuditFilters } from '@/lib/hr-admin-audit-core';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 系統管理員操作紀錄。GET ?q=關鍵字&before=上一頁最後一筆編號 → { rows, hasMore }
export async function GET(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    if (principal?.role !== 'admin') return NextResponse.json({ error: '僅系統管理者可查看操作紀錄。' }, { status: 403 });
    await ensureAuditSchema();
    const { sql, params, limit } = buildAdminAuditQuery(normalizeAdminAuditFilters(new URL(request.url).searchParams));
    const rows = await query(sql, params);
    return NextResponse.json({ rows: rows.slice(0, limit), hasMore: rows.length > limit });
  } catch (error) {
    console.error('hr_admin_audit_read_failed', error?.name || 'Error');
    return NextResponse.json({ error: '讀取操作紀錄失敗，請稍後再試。' }, { status: 500 });
  }
}

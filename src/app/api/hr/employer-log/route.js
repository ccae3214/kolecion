import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { listLoggableEmployers, readEmployerLog } from '@/lib/hr-employer-log';
import { query } from '@/lib/db';
import { employerLogAudience, normalizeEmployerLogFilters } from '@/lib/hr-employer-log-core';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 雇主會員的活動紀錄。
//   雇主本人：只看得到自己的紀錄（employerId 由登入身分決定，不接受前端傳入）。
//   系統管理者：看全部，或用 employerId 只看某位雇主。
//   台灣仲介：只能看自己機構所屬雇主（須帶 employerId 且 agency_id 相符）。
// 菲律賓仲介、工作者、訓練中心等其他身分一律 403。
export async function GET(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    const filters = normalizeEmployerLogFilters(new URL(request.url).searchParams);
    let scope;
    let audience;
    if (principal?.role === 'employer') {
      audience = employerLogAudience(principal, { id: principal.employer_id });
      if (!audience) return NextResponse.json({ error: '找不到你的雇主資料。' }, { status: 403 });
      scope = { employerId: Number(principal.employer_id) };
    } else if (principal?.role === 'agency' && principal.agency_type === 'taiwan') {
      // 台灣仲介代雇主操作時可看所屬雇主的活動紀錄（確認代操作有留下紀錄）；跨機構一律擋。
      const employerId = Number(filters.employerId);
      const owned = employerId ? await query('SELECT id FROM hr_employers WHERE id=$1 AND agency_id=$2', [employerId, principal.agency_id]) : [];
      if (!owned.length) return NextResponse.json({ error: '只能查看自己機構所屬雇主的活動紀錄。' }, { status: 403 });
      audience = 'staff';
      scope = { employerId };
    } else if (principal?.role === 'admin') {
      audience = 'staff';
      scope = { employerId: filters.employerId };
    } else {
      return NextResponse.json({ error: '只有雇主本人與系統管理者可以查看雇主活動紀錄。' }, { status: 403 });
    }
    const log = await readEmployerLog({ ...scope, q: filters.q, beforeId: filters.beforeId, viewerRole: principal.role });
    const employers = principal?.role === 'admin' ? await listLoggableEmployers() : [];
    return NextResponse.json({ audience, ...log, employers }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('hr_employer_log_read_failed', error?.name || 'Error');
    return NextResponse.json({ error: '讀取活動紀錄失敗，請稍後再試。' }, { status: 500 });
  }
}

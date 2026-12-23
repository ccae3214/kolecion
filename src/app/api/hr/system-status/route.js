import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { getSystemStatus } from '@/lib/hr-system-status-store';
import { logError } from '@/lib/hr-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 系統狀態（第四輪第 12 項）：job 執行紀錄、outbox、遷移、備份、OCR 佇列、
// 一致性漂移。只有系統管理者看得到（後端驗證，不靠前端藏）。
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    if (principal?.role !== 'admin') {
      return NextResponse.json({ error: '僅系統管理者可查看系統狀態。' }, { status: 403 });
    }
    return NextResponse.json(await getSystemStatus());
  } catch (error) {
    logError('hr_system_status_read_failed', error);
    return NextResponse.json({ error: '讀取系統狀態失敗，請稍後再試。' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import {
  PRESENCE_CREDIT_CAP_SECONDS,
  PRESENCE_STATS_RETENTION_DAYS,
  buildDailyPresenceSeries,
  canViewOnlinePresence,
  presenceStatsRanges,
} from '@/lib/hr-presence-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 每日／每週／每月上線時數（估計值）：僅系統管理員可讀。
// 資料來自 hr_member_presence_daily 每日彙總（heartbeat 間隔封頂累計），
// 不含逐次上線時間軸或頁面歷史。日期範圍以 Asia/Taipei 切分，
// 本週為週一至週日。?memberKey= 指定會員看近 30 天每日明細，
// 未指定時預設本月時數最高者。
export async function GET(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    if (!canViewOnlinePresence(principal)) {
      return NextResponse.json({ error: '僅系統管理者可查看上線時數。' }, { status: 403 });
    }
    const now = new Date();
    const ranges = presenceStatsRanges(now);
    const rows = await query(
      `SELECT d.member_key,
              MAX(d.member_id) AS member_id,
              COALESCE(NULLIF(MAX(m.display_name), ''), MAX(d.display_name)) AS display_name,
              CASE WHEN MAX(m.admin_scope) = 'system' THEN 'admin'
                   ELSE COALESCE(MAX(m.role), MAX(d.role)) END AS role,
              COALESCE(SUM(d.online_seconds) FILTER (WHERE d.day = $1), 0)::int AS today_seconds,
              COALESCE(SUM(d.online_seconds) FILTER (WHERE d.day BETWEEN $2 AND $3), 0)::int AS week_seconds,
              COALESCE(SUM(d.online_seconds) FILTER (WHERE d.day BETWEEN $4 AND $5), 0)::int AS month_seconds,
              MIN(d.day)::text AS first_day,
              MAX(d.day)::text AS last_day
         FROM hr_member_presence_daily d
         LEFT JOIN hr_members m ON m.id = d.member_id AND m.active = TRUE
        GROUP BY d.member_key
        ORDER BY month_seconds DESC, week_seconds DESC, today_seconds DESC`,
      [ranges.today, ranges.weekStart, ranges.weekEnd, ranges.monthStart, ranges.monthEnd],
    );
    const members = rows.map(row => ({
      memberKey: row.member_key,
      memberId: row.member_id,
      name: row.display_name || '—',
      role: row.role || null,
      todaySeconds: row.today_seconds,
      weekSeconds: row.week_seconds,
      monthSeconds: row.month_seconds,
      firstDay: row.first_day,
      lastDay: row.last_day,
    }));
    const requestedKey = new URL(request.url).searchParams.get('memberKey');
    const selected = members.find(member => member.memberKey === requestedKey) || members[0] || null;
    let daily = [];
    if (selected) {
      const dailyRows = await query(
        `SELECT day::text AS day, online_seconds
           FROM hr_member_presence_daily
          WHERE member_key = $1 AND day >= $2
          ORDER BY day`,
        [selected.memberKey, ranges.last30Start],
      );
      daily = buildDailyPresenceSeries(dailyRows, now, 30);
    }
    return NextResponse.json({
      generatedAt: now.toISOString(),
      timezone: 'Asia/Taipei',
      today: ranges.today,
      week: { start: ranges.weekStart, end: ranges.weekEnd },
      month: { start: ranges.monthStart, end: ranges.monthEnd },
      creditCapSeconds: PRESENCE_CREDIT_CAP_SECONDS,
      retentionDays: PRESENCE_STATS_RETENTION_DAYS,
      statsSince: members.reduce(
        (earliest, member) => (!earliest || member.firstDay < earliest ? member.firstDay : earliest),
        null,
      ),
      members,
      selected: selected ? { ...selected, daily } : null,
    });
  } catch (error) {
    console.error('hr_presence_stats_read_failed', error?.name || 'Error');
    return NextResponse.json({ error: '讀取上線時數失敗，請稍後再試。' }, { status: 500 });
  }
}

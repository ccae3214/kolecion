import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import {
  PRESENCE_ONLINE_WINDOW_SECONDS,
  PRESENCE_STATS_RETENTION_DAYS,
  addDaysToDayKey,
  canViewOnlinePresence,
  creditPresenceInterval,
  dedupeOnlinePresence,
  sanitizePresenceActivity,
  taipeiDayKey,
} from '@/lib/hr-presence-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 線上會員 presence：
// - POST：已登入會員 heartbeat，只回報 pathname，伺服器端收斂成區段標籤後
//   upsert 一人一列（目前狀態覆寫，不是行為歷史）；同時依與上次 heartbeat
//   的間隔（封頂 90 秒、跨台北午夜拆分）累計每日上線秒數到
//   hr_member_presence_daily，只存每日總量、不存時間軸。
// - GET：僅系統管理員（role='admin'）可讀線上人數與名單。
// 隱私邊界：不保存 query/hash、輸入或訊息內容、IP、完整 user-agent；
// 路徑中的 ID 在 sanitizePresenceActivity 遮罩。env 管理員沒有會員列，
// presence_key 用身分雜湊，不把 email/LINE ID 明文寫進 presence 表。

function presenceKeyFor(principal, session) {
  if (principal?.id != null) return `member:${principal.id}`;
  const identity = session?.user?.email?.trim().toLowerCase() || session?.user?.lineUserId || '';
  return `admin:${createHash('sha256').update(identity).digest('hex')}`;
}

export async function POST(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  let client;
  try {
    const principal = await getHrPrincipal(session);
    if (!principal) return NextResponse.json({ error: '尚未建立會員身分。' }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const activity = sanitizePresenceActivity(body?.pathname);
    const presenceKey = presenceKeyFor(principal, session);
    const displayName = String(principal.name || principal.display_name || '').slice(0, 200);
    const now = new Date();

    client = await pool.connect();
    await client.query('BEGIN');
    // 同一會員的 heartbeat 序列化（多分頁同時送也不重複累計時數）。
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [presenceKey]);
    const previous = (await client.query(
      'SELECT last_seen_at FROM hr_member_presence WHERE presence_key = $1',
      [presenceKey],
    )).rows[0];
    await client.query(
      `INSERT INTO hr_member_presence
         (presence_key, member_id, display_name, role, activity_path, activity_label_zh, activity_label_en, last_seen_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       ON CONFLICT (presence_key) DO UPDATE SET
         member_id = EXCLUDED.member_id,
         display_name = EXCLUDED.display_name,
         role = EXCLUDED.role,
         activity_path = EXCLUDED.activity_path,
         activity_label_zh = EXCLUDED.activity_label_zh,
         activity_label_en = EXCLUDED.activity_label_en,
         last_seen_at = EXCLUDED.last_seen_at,
         updated_at = EXCLUDED.updated_at`,
      [
        presenceKey,
        principal.id ?? null,
        displayName,
        principal.role || null,
        activity.path,
        activity.labelZh,
        activity.labelEn,
        now,
      ],
    );
    // 每日上線時數累計：savepoint 隔離，彙總表有問題時不拖垮 presence 本身。
    await client.query('SAVEPOINT presence_daily_credit');
    try {
      for (const credit of creditPresenceInterval(previous?.last_seen_at, now)) {
        await client.query(
          `INSERT INTO hr_member_presence_daily
             (member_key, member_id, display_name, role, day, online_seconds, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (member_key, day) DO UPDATE SET
             member_id = EXCLUDED.member_id,
             display_name = EXCLUDED.display_name,
             role = EXCLUDED.role,
             online_seconds = hr_member_presence_daily.online_seconds + EXCLUDED.online_seconds,
             updated_at = NOW()`,
          [presenceKey, principal.id ?? null, displayName, principal.role || null, credit.day, credit.seconds],
        );
      }
      // 清理策略：每日彙總保留 400 天，順手刪過期列（day 索引範圍刪除）。
      await client.query(
        'DELETE FROM hr_member_presence_daily WHERE day < $1',
        [addDaysToDayKey(taipeiDayKey(now), -PRESENCE_STATS_RETENTION_DAYS)],
      );
      await client.query('RELEASE SAVEPOINT presence_daily_credit');
    } catch (creditError) {
      await client.query('ROLLBACK TO SAVEPOINT presence_daily_credit');
      console.error('hr_presence_daily_credit_failed', creditError?.name || 'Error');
    }
    // 清理策略：presence 只留目前狀態，超過 7 天沒 heartbeat 的列順手刪掉
    // （last_seen 索引範圍刪除、表本身一人一列，不會累積成歷史）。
    await client.query(`DELETE FROM hr_member_presence WHERE last_seen_at < NOW() - INTERVAL '7 days'`);
    await client.query('COMMIT');
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('hr_presence_heartbeat_failed', error?.name || 'Error');
    return NextResponse.json({ error: 'Presence heartbeat failed' }, { status: 500 });
  } finally {
    client?.release();
  }
}

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const principal = await getHrPrincipal(session);
    if (!canViewOnlinePresence(principal)) {
      return NextResponse.json({ error: '僅系統管理者可查看線上會員。' }, { status: 403 });
    }
    const rows = await query(
      `SELECT p.presence_key, p.member_id,
              COALESCE(NULLIF(m.display_name, ''), p.display_name) AS display_name,
              CASE WHEN m.admin_scope = 'system' THEN 'admin' ELSE COALESCE(m.role, p.role) END AS role,
              p.activity_path, p.activity_label_zh, p.activity_label_en, p.last_seen_at
         FROM hr_member_presence p
         LEFT JOIN hr_members m ON m.id = p.member_id AND m.active = TRUE
        WHERE p.last_seen_at >= NOW() - ($1 || ' seconds')::interval
        ORDER BY p.last_seen_at DESC`,
      [String(PRESENCE_ONLINE_WINDOW_SECONDS)],
    );
    const members = dedupeOnlinePresence(rows).map(row => ({
      memberId: row.member_id,
      name: row.display_name || '—',
      role: row.role || null,
      activityPath: row.activity_path,
      activityLabelZh: row.activity_label_zh,
      activityLabelEn: row.activity_label_en,
      lastSeenAt: row.last_seen_at,
    }));
    return NextResponse.json({
      count: members.length,
      windowSeconds: PRESENCE_ONLINE_WINDOW_SECONDS,
      generatedAt: new Date().toISOString(),
      members,
    });
  } catch (error) {
    console.error('hr_presence_read_failed', error?.name || 'Error');
    return NextResponse.json({ error: '讀取線上會員失敗，請稍後再試。' }, { status: 500 });
  }
}

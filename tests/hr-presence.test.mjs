import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PRESENCE_CREDIT_CAP_SECONDS,
  PRESENCE_HEARTBEAT_SECONDS,
  PRESENCE_ONLINE_WINDOW_SECONDS,
  PRESENCE_STATS_RETENTION_DAYS,
  buildDailyPresenceSeries,
  canViewOnlinePresence,
  creditPresenceInterval,
  dedupeOnlinePresence,
  formatOnlineDuration,
  isPresenceOnline,
  presenceStatsRanges,
  sanitizePresenceActivity,
  summarizePresenceStats,
  taipeiDayKey,
} from '../src/lib/hr-presence-core.js';
import { SCHEMA_MIGRATIONS } from '../src/lib/schema-migrations/index.js';

const read = path => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

test('活動標籤：去 query/hash、遮罩 ID、認不得的路徑不保存原始路徑', () => {
  assert.deepEqual(sanitizePresenceActivity('/hr/chat?room=secret#top'),
    { path: '/hr/chat', labelZh: '聊天', labelEn: 'Chat' });
  assert.deepEqual(sanitizePresenceActivity('/hr/workers/12345'),
    { path: '/hr/workers', labelZh: '工作者資料', labelEn: 'Worker profile' });
  assert.equal(sanitizePresenceActivity('/hr/matching/pick/987').path, '/hr/matching/pick');
  assert.equal(sanitizePresenceActivity('/hr/unknown/secret-id').path, '/hr');
  assert.equal(sanitizePresenceActivity('https://evil.example/phish').path, '/');
  assert.equal(sanitizePresenceActivity('').labelZh, '工作起點');
});

test('線上時間窗 90 秒、heartbeat 45 秒；多分頁同會員只算一人', () => {
  assert.equal(PRESENCE_ONLINE_WINDOW_SECONDS, 90);
  assert.equal(PRESENCE_HEARTBEAT_SECONDS, 45);
  const now = Date.parse('2026-12-25T08:00:00Z');
  assert.equal(isPresenceOnline('2026-12-25T07:58:31Z', now), true);
  assert.equal(isPresenceOnline('2026-12-25T07:58:29Z', now), false);
  const rows = [
    { member_id: 7, presence_key: 'member:7', last_seen_at: '2026-12-25T07:59:00Z', activity_path: '/hr/chat' },
    { member_id: 7, presence_key: 'member:7', last_seen_at: '2026-12-25T07:59:50Z', activity_path: '/hr/training' },
    { member_id: 8, presence_key: 'member:8', last_seen_at: '2026-12-25T07:59:40Z', activity_path: '/hr' },
    { member_id: 9, presence_key: 'member:9', last_seen_at: '2026-12-25T07:50:00Z', activity_path: '/hr' },
    { member_id: null, presence_key: 'admin:abc', last_seen_at: '2026-12-25T07:59:55Z', activity_path: '/hr/audit-log' },
  ];
  const online = dedupeOnlinePresence(rows, now);
  assert.equal(online.length, 3);
  assert.equal(online.find(row => row.member_id === 7).activity_path, '/hr/training');
});

test('只有系統管理員可看線上名單', () => {
  assert.equal(canViewOnlinePresence({ role: 'admin' }), true);
  for (const role of ['worker', 'employer', 'agency', 'training_center', 'system_admin', null]) {
    assert.equal(canViewOnlinePresence({ role }), false, String(role));
  }
  assert.equal(canViewOnlinePresence(null), false);
});

test('API 授權與隱私邊界：401/403、伺服器端 sanitize、不存 IP/user-agent', () => {
  const route = read('src/app/api/hr/presence/route.js');
  assert.match(route, /status: 401/);
  assert.match(route, /canViewOnlinePresence\(principal\)/);
  assert.match(route, /status: 403/);
  assert.match(route, /sanitizePresenceActivity\(body\?\.pathname\)/);
  assert.doesNotMatch(route, /headers\.get\(['"](?:user-agent|x-forwarded-for|cookie)/i);
  assert.match(route, /ON CONFLICT \(presence_key\) DO UPDATE/);
});

test('migration 0002 建 presence 表與 last_seen 索引並已登記', () => {
  const migration = SCHEMA_MIGRATIONS.find(item => item.version === 2);
  assert.ok(migration);
  assert.equal(migration.name, '0002_hr_member_presence');
  assert.match(migration.sql, /CREATE TABLE IF NOT EXISTS hr_member_presence/);
  assert.match(migration.sql, /REFERENCES hr_members\(id\) ON DELETE CASCADE/);
  assert.match(migration.sql, /hr_member_presence_last_seen_idx/);
});

test('前端 heartbeat 與管理員入口存在', () => {
  const heartbeat = read('src/components/HrPresenceHeartbeat.jsx');
  assert.match(heartbeat, /visibilityState/);
  assert.match(heartbeat, /PRESENCE_HEARTBEAT_SECONDS \* 1000/);
  assert.match(heartbeat, /window\.location\.pathname/);
  assert.doesNotMatch(heartbeat, /location\.search|location\.hash|document\.title/);
  assert.match(read('src/app/providers.jsx'), /HrPresenceHeartbeat/);
  assert.match(read('src/components/HrAdminActivityLog.jsx'), /HrOnlineMembers/);
  assert.match(read('src/components/HrOnlineMembers.jsx'), /setInterval\(load, 15000\)/);
});

test('上線時數累計：間隔封頂 90 秒、第一次不灌水、異常間隔不計', () => {
  assert.equal(PRESENCE_CREDIT_CAP_SECONDS, 90);
  assert.equal(PRESENCE_STATS_RETENTION_DAYS, 400);
  // 正常 heartbeat 間隔 45 秒全額計入當日（台北日期）。
  assert.deepEqual(
    creditPresenceInterval('2026-12-25T02:00:00Z', '2026-12-25T02:00:45Z'),
    [{ day: '2026-12-25', seconds: 45 }]);
  // 關頁 5 小時後回來，最多補 90 秒。
  assert.deepEqual(
    creditPresenceInterval('2026-12-25T02:00:00Z', '2026-12-25T07:00:00Z'),
    [{ day: '2026-12-25', seconds: 90 }]);
  assert.deepEqual(creditPresenceInterval(null, '2026-12-25T02:00:00Z'), []);
  assert.deepEqual(creditPresenceInterval('2026-12-25T02:00:45Z', '2026-12-25T02:00:00Z'), []);
  assert.deepEqual(creditPresenceInterval('not-a-date', '2026-12-25T02:00:00Z'), []);
});

test('上線時數累計：跨台北午夜正確拆到兩天', () => {
  // 台北 2026-12-25 23:59:30 → 12-26 00:01:00，共 90 秒拆 30/60。
  assert.deepEqual(
    creditPresenceInterval('2026-12-25T15:59:30Z', '2026-12-25T16:01:00Z'),
    [{ day: '2026-12-25', seconds: 30 }, { day: '2026-12-26', seconds: 60 }]);
  assert.equal(taipeiDayKey('2026-12-25T16:30:00Z'), '2026-12-26');
  assert.equal(taipeiDayKey('2026-12-25T15:59:59Z'), '2026-12-25');
});

test('週／月彙總邊界：台北時區、週一至週日', () => {
  // 台北 2026-12-26（週六）00:30。
  const ranges = presenceStatsRanges(Date.parse('2026-12-25T16:30:00Z'));
  assert.equal(ranges.today, '2026-12-26');
  assert.equal(ranges.weekStart, '2026-12-21');
  assert.equal(ranges.weekEnd, '2026-12-27');
  assert.equal(ranges.monthStart, '2026-12-01');
  assert.equal(ranges.monthEnd, '2026-12-31');
  assert.equal(ranges.last30Start, '2026-11-27');
  // 週日與下週一的邊界、跨年月份。
  const sunday = presenceStatsRanges(Date.parse('2026-12-27T04:00:00Z'));
  assert.equal(sunday.weekStart, '2026-12-21');
  const monday = presenceStatsRanges(Date.parse('2026-12-27T16:00:00Z'));
  assert.equal(monday.today, '2026-12-28');
  assert.equal(monday.weekStart, '2026-12-28');
  assert.equal(monday.monthEnd, '2026-12-31');
  const summary = summarizePresenceStats([
    { day: '2026-12-26', online_seconds: 3600 },
    { day: '2026-12-21', online_seconds: 1800 },
    { day: '2026-12-20', online_seconds: 900 },
    { day: '2026-11-30', online_seconds: 7200 },
  ], Date.parse('2026-12-25T16:30:00Z'));
  assert.equal(summary.todaySeconds, 3600);
  assert.equal(summary.weekSeconds, 5400);
  assert.equal(summary.monthSeconds, 6300);
  const series = buildDailyPresenceSeries(
    [{ day: '2026-12-26', online_seconds: 60 }], Date.parse('2026-12-25T16:30:00Z'), 30);
  assert.equal(series.length, 30);
  assert.deepEqual(series.at(-1), { day: '2026-12-26', seconds: 60 });
  assert.deepEqual(series[0], { day: '2026-11-27', seconds: 0 });
});

test('上線時數格式化中英文', () => {
  assert.equal(formatOnlineDuration(3661, 'zh'), '1 小時 1 分鐘');
  assert.equal(formatOnlineDuration(3600, 'zh'), '1 小時 0 分鐘');
  assert.equal(formatOnlineDuration(125, 'zh'), '2 分鐘');
  assert.equal(formatOnlineDuration(30, 'zh'), '不到 1 分鐘');
  assert.equal(formatOnlineDuration(0, 'zh'), '0 分鐘');
  assert.equal(formatOnlineDuration(3661, 'en'), '1h 1m');
  assert.equal(formatOnlineDuration(0, 'en'), '0m');
});

test('migration 0003 建每日彙總表並已登記；stats API 僅管理員', () => {
  const migration = SCHEMA_MIGRATIONS.find(item => item.version === 3);
  assert.ok(migration);
  assert.equal(migration.name, '0003_hr_member_presence_daily');
  assert.match(migration.sql, /CREATE TABLE IF NOT EXISTS hr_member_presence_daily/);
  assert.match(migration.sql, /PRIMARY KEY \(member_key, day\)/);
  assert.match(migration.sql, /REFERENCES hr_members\(id\) ON DELETE CASCADE/);
  const route = read('src/app/api/hr/presence/route.js');
  assert.match(route, /creditPresenceInterval\(previous\?\.last_seen_at, now\)/);
  assert.match(route, /hr_member_presence_daily/);
  assert.match(route, /pg_advisory_xact_lock/);
  const stats = read('src/app/api/hr/presence/stats/route.js');
  assert.match(stats, /status: 401/);
  assert.match(stats, /canViewOnlinePresence\(principal\)/);
  assert.match(stats, /status: 403/);
  assert.doesNotMatch(stats, /headers\.get\(['"](?:user-agent|x-forwarded-for|cookie)/i);
  const ui = read('src/components/HrOnlineMembers.jsx');
  assert.match(ui, /\/api\/hr\/presence\/stats/);
  assert.match(ui, /formatOnlineDuration/);
});

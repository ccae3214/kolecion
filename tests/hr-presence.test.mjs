import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PRESENCE_HEARTBEAT_SECONDS,
  PRESENCE_ONLINE_WINDOW_SECONDS,
  canViewOnlinePresence,
  dedupeOnlinePresence,
  isPresenceOnline,
  sanitizePresenceActivity,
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

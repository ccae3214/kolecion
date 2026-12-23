import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBackupHeartbeat, backupHeartbeatDetail } from '../src/lib/hr-backup-heartbeat.js';
import { runBackupHeartbeat } from '../src/lib/hr-backup-heartbeat-store.js';
import { EVENT_RECIPIENTS, EVENT_COOLDOWN_MINUTES, eventNoticeText } from '../src/lib/hr-member-notices.js';
import { sqliteBackupFileName, sqliteBackupsToPrune, backupMetaSql } from '../scripts/db-backup-lib.mjs';

const now = new Date('2026-12-23T20:00:00Z');
const hoursAgo = h => new Date(now.getTime() - h * 3600000).toISOString();

test('evaluateBackupHeartbeat：新鮮備份不告警，逾 36 小時或從未成功才 stale', () => {
  assert.deepEqual(evaluateBackupHeartbeat({ lastBackupAt: hoursAgo(3), now }).stale, []);
  assert.deepEqual(
    evaluateBackupHeartbeat({ lastBackupAt: hoursAgo(40), now }).stale,
    [{ kind: 'backup', lastAt: hoursAgo(40), ageHours: 40 }]);
  assert.deepEqual(
    evaluateBackupHeartbeat({ lastBackupAt: null, now }).stale,
    [{ kind: 'backup', lastAt: null, ageHours: null }]);
});

test('evaluateBackupHeartbeat：R2/SQLite 曾成功後停掉會被抓；從未啟用不誤報，expected 強制檢查', () => {
  const base = { lastBackupAt: hoursAgo(1), now };
  assert.deepEqual(evaluateBackupHeartbeat(base).stale, []);
  assert.deepEqual(
    evaluateBackupHeartbeat({ ...base, lastR2At: hoursAgo(72), lastSqliteAt: hoursAgo(50) }).stale.map(s => s.kind),
    ['r2', 'sqlite']);
  assert.deepEqual(
    evaluateBackupHeartbeat({ ...base, r2Expected: true }).stale.map(s => s.kind), ['r2']);
  assert.equal(backupHeartbeatDetail([{ kind: 'r2', ageHours: 72 }, { kind: 'sqlite', ageHours: null }]), 'r2:72h,sqlite:never');
});

function fakeDb(meta) {
  const writes = [];
  return {
    writes,
    query: async (sql, params) => {
      if (sql.startsWith('SELECT key,value FROM hr_system_meta')) {
        return { rows: Object.entries(meta).filter(([k]) => params[0].includes(k)).map(([key, value]) => ({ key, value })) };
      }
      if (sql.startsWith('INSERT INTO hr_system_meta')) { writes.push(params); return { rows: [] }; }
      throw new Error(`unexpected sql: ${sql}`);
    },
  };
}

test('runBackupHeartbeat：過期通知管理員並記告警時間，24 小時內不重複', async () => {
  const calls = [];
  const notify = async (event, ctx) => { calls.push([event, ctx]); return 2; };
  const db = fakeDb({ last_backup_at: hoursAgo(60) });
  const result = await runBackupHeartbeat({ db, now, env: {}, notify });
  assert.equal(result.stale, 1);
  assert.equal(result.alerted, 1);
  assert.equal(calls[0][0], 'backup_stale');
  assert.match(calls[0][1].detail.summary, /backup:60h/);
  assert.equal(db.writes.length, 1);

  const cooled = fakeDb({ last_backup_at: hoursAgo(60), backup_heartbeat_last_alert_at: hoursAgo(2) });
  const second = await runBackupHeartbeat({ db: cooled, now, env: {}, notify });
  assert.equal(second.cooldown, 1);
  assert.equal(calls.length, 1);
});

test('runBackupHeartbeat：新鮮不通知；off 直接跳過', async () => {
  let called = 0;
  const notify = async () => { called += 1; return 1; };
  const fresh = await runBackupHeartbeat({ db: fakeDb({ last_backup_at: hoursAgo(2) }), now, env: {}, notify });
  assert.equal(fresh.stale, 0);
  const off = await runBackupHeartbeat({ db: fakeDb({}), now, env: { HR_BACKUP_HEARTBEAT: 'off' }, notify });
  assert.equal(off.skipped, 'off');
  assert.equal(called, 0);
});

test('backup_stale 事件：只通知管理員、冷卻 24 小時、三語文案存在', () => {
  assert.deepEqual(EVENT_RECIPIENTS.backup_stale, ['admin']);
  assert.equal(EVENT_COOLDOWN_MINUTES.backup_stale, 24 * 60);
  for (const lang of ['zh', 'en', 'tl']) {
    assert.match(eventNoticeText('backup_stale', lang, { summary: 'backup:60h', maxAgeHours: 36 }), /60h/);
  }
});

test('sqlite 備份檔名與保留清理只碰 accounting_*.sqlite3', () => {
  assert.equal(sqliteBackupFileName(new Date(2026, 11, 23, 17, 0, 5)), 'accounting_20261223-170005.sqlite3');
  assert.deepEqual(sqliteBackupsToPrune([
    'accounting_20261221-170000.sqlite3', 'accounting_20261223-170000.sqlite3',
    'accounting_20261222-170000.sqlite3', 'kolecion_db_20261223-170000.dump', 'notes.txt',
  ], 2), ['accounting_20261221-170000.sqlite3']);
});

test('backupMetaSql：只寫成功鍵、跳脫單引號、detail 不自成一列', () => {
  const sql = backupMetaSql({
    last_backup_at: '2026-12-23T09:00:00Z', last_backup_at_detail: "a'b.dump",
    last_r2_backup_at: '', last_sqlite_backup_at: '2026-12-23T09:00:00Z',
    last_sqlite_backup_at_detail: 'accounting_x.sqlite3',
  });
  assert.match(sql, /'last_backup_at','2026-12-23T09:00:00Z','a''b\.dump'/);
  assert.match(sql, /'last_sqlite_backup_at'/);
  assert.doesNotMatch(sql, /last_r2_backup_at/);
  assert.doesNotMatch(sql, /_detail'/);
  assert.equal(backupMetaSql({}), '');
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  backupSummary, BYTEA_TABLES, databaseSummary, getSystemStatus,
} from '../src/lib/hr-system-status-store.js';
import { backupMetaSql } from '../scripts/db-backup-lib.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// 假 DB：只回容量三查詢的列，其餘回空（getSystemStatus 整合測試也靠這個）。
function capacityDb({ byteaRows, failDatabase = false } = {}) {
  const calls = [];
  const defaultBytea = [
    { table_name: 'hr_document_files', total_bytes: '4000' },
    { table_name: 'hr_chat_attachments', total_bytes: 500 },
    { table_name: 'hr_worker_photos', total_bytes: 300 },
    { table_name: 'hr_employer_documents', total_bytes: 200 },
    { table_name: 'hr_agency_records', total_bytes: null },
    { table_name: 'hr_agency_certificates', total_bytes: 0 },
  ];
  return {
    calls,
    query: async sql => {
      calls.push(sql);
      if (sql.includes('pg_database_size')) {
        if (failDatabase) throw Object.assign(new Error('boom'), { code: '42501' });
        return { rows: [{ total_bytes: '10000' }] };
      }
      if (sql.includes('LIMIT 10')) {
        return {
          rows: [
            { table_name: 'hr_document_files', total_bytes: '4000' },
            { table_name: 'hr_cases', total_bytes: 1000 },
          ],
        };
      }
      if (sql.includes('AS spec(ord, table_name)')) return { rows: byteaRows || defaultBytea };
      if (sql.includes("key IN ('last_backup_at'")) {
        return {
          rows: [
            { key: 'last_backup_at', value: '2026-12-24T01:00:00Z', detail: 'kolecion_db_20261224-010000.dump' },
            { key: 'last_backup_size_bytes', value: '2048', detail: 'kolecion_db_20261224-010000.dump' },
            { key: 'last_backup_duration_ms', value: '1234', detail: 'kolecion_db_20261224-010000.dump' },
          ],
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('DB 容量：總大小、Top 10 大表、BYTEA 合計與佔比，缺表回 null 且合計標不完整', async () => {
  const db = capacityDb();
  const database = await databaseSummary(db);
  assert.equal(database.totalBytes, 10000);
  assert.deepEqual(database.largestTables, [
    { table: 'hr_document_files', totalBytes: 4000, sharePercent: 40 },
    { table: 'hr_cases', totalBytes: 1000, sharePercent: 10 },
  ]);
  assert.equal(database.bytea.totalBytes, 5000);
  assert.equal(database.bytea.sharePercent, 50);
  assert.equal(database.bytea.complete, false, 'hr_agency_records 未建，合計不完整');
  assert.deepEqual(
    database.bytea.tables.map(row => [row.table, row.totalBytes]),
    [
      ['hr_document_files', 4000], ['hr_chat_attachments', 500], ['hr_worker_photos', 300],
      ['hr_employer_documents', 200], ['hr_agency_records', null], ['hr_agency_certificates', 0],
    ]);
  assert.equal(database.bytea.tables[0].sharePercent, 40);
  assert.equal(database.bytea.tables[4].sharePercent, null);
  // 查詢形狀：總大小、限 public schema 的 pg_total_relation_size Top 10、BYTEA 左連接缺表 null。
  const sql = db.calls.join('\n');
  assert.match(sql, /pg_database_size\(current_database\(\)\)/);
  assert.match(sql, /n\.nspname = 'public'/);
  assert.match(sql, /pg_total_relation_size\(c\.oid\)/);
  assert.match(sql, /LIMIT 10/);
  assert.match(sql, /LEFT JOIN pg_class/);
  for (const table of BYTEA_TABLES) assert.ok(sql.includes(`'${table}'`), table);
  assert.deepEqual(BYTEA_TABLES, [
    'hr_document_files', 'hr_chat_attachments', 'hr_worker_photos',
    'hr_employer_documents', 'hr_agency_records', 'hr_agency_certificates',
  ]);
});

test('DB 容量：BYTEA 表全未建時合計與佔比 null，不冒充 0', async () => {
  const database = await databaseSummary(capacityDb({
    byteaRows: BYTEA_TABLES.map(table => ({ table_name: table, total_bytes: null })),
  }));
  assert.equal(database.bytea.totalBytes, null);
  assert.equal(database.bytea.sharePercent, null);
  assert.equal(database.bytea.complete, false);
  assert.ok(database.bytea.tables.every(row => row.totalBytes === null && row.sharePercent === null));
});

test('備份大小／耗時：meta 紀錄優先，舊紀錄用 HR_BACKUP_DIR 對檔名 stat 補大小', async () => {
  const fromMeta = await backupSummary(capacityDb(), { env: {} });
  assert.equal(fromMeta.source, 'record');
  assert.equal(fromMeta.sizeBytes, 2048);
  assert.equal(fromMeta.durationMs, 1234);

  const legacyDb = {
    query: async () => ({
      rows: [{ key: 'last_backup_at', value: '2026-12-23T01:00:00Z', detail: 'kolecion_db_20261223-010000.dump' }],
    }),
  };
  const statPaths = [];
  const legacy = await backupSummary(legacyDb, {
    env: { HR_BACKUP_DIR: '/backups' },
    statImpl: async path => {
      statPaths.push(path);
      return { size: 4096, mtime: new Date(), isFile: () => true };
    },
  });
  assert.equal(legacy.sizeBytes, 4096);
  assert.equal(legacy.durationMs, null, '舊紀錄沒有耗時來源，不捏造');
  assert.deepEqual(statPaths, ['/backups/kolecion_db_20261223-010000.dump']);

  // detail 被改成路徑也不能跳出備份資料夾：只取 basename。
  const evilDb = {
    query: async () => ({
      rows: [{ key: 'last_backup_at', value: '2026-12-23T01:00:00Z', detail: '..\\..\\secret.dump' }],
    }),
  };
  await backupSummary(evilDb, {
    env: { HR_BACKUP_DIR: '/backups' },
    statImpl: async path => { statPaths.push(path); return { size: 1, isFile: () => true }; },
  });
  assert.equal(statPaths.at(-1), '/backups/secret.dump');

  // meta 值壞掉（非數字／負數）回 null，不顯示假數字。
  const badDb = {
    query: async () => ({
      rows: [
        { key: 'last_backup_at', value: '2026-12-23T01:00:00Z', detail: 'x.dump' },
        { key: 'last_backup_size_bytes', value: 'abc' },
        { key: 'last_backup_duration_ms', value: '-5' },
      ],
    }),
  };
  const bad = await backupSummary(badDb, { env: {} });
  assert.equal(bad.sizeBytes, null);
  assert.equal(bad.durationMs, null);
});

test('備份大小／耗時：env 來源 null、directory 來源取 stat 大小、未設定全 null', async () => {
  const noMeta = { query: async () => { throw new Error('no table'); } };
  const fromEnv = await backupSummary(noMeta, { env: { HR_LAST_BACKUP_AT: '2026-12-24T00:00:00Z' } });
  assert.deepEqual([fromEnv.sizeBytes, fromEnv.durationMs], [null, null]);

  const files = {
    'kolecion_db_20261223-010000.dump': { size: 1024, mtime: new Date('2026-12-23T01:00:00Z'), isFile: () => true },
    'kolecion_db_20261224-010000.dump': { size: 8192, mtime: new Date('2026-12-24T01:00:00Z'), isFile: () => true },
    'kolecion_db_20261224-020000.dump.partial': { size: 999, mtime: new Date('2026-12-24T02:00:00Z'), isFile: () => true },
  };
  const fromDir = await backupSummary(noMeta, {
    env: { HR_BACKUP_DIR: '/backups' },
    readdirImpl: async () => Object.keys(files),
    statImpl: async path => files[path.split('/').pop()],
  });
  assert.equal(fromDir.source, 'directory');
  assert.equal(fromDir.detail, 'kolecion_db_20261224-010000.dump');
  assert.equal(fromDir.sizeBytes, 8192);
  assert.equal(fromDir.durationMs, null);

  assert.deepEqual(await backupSummary(noMeta, { env: {} }), {
    configured: false, lastBackupAt: null, detail: '', source: null, sizeBytes: null, durationMs: null,
  });
});

test('備份腳本 meta：大小／耗時同批寫入，沒成功不寫', () => {
  const sql = backupMetaSql({
    last_backup_at: '2026-12-24T01:00:00Z', last_backup_at_detail: 'kolecion_db.dump',
    last_backup_size_bytes: '2048', last_backup_size_bytes_detail: 'kolecion_db.dump',
    last_backup_duration_ms: '1234', last_backup_duration_ms_detail: 'kolecion_db.dump',
  });
  assert.match(sql, /'last_backup_size_bytes','2048','kolecion_db\.dump'/);
  assert.match(sql, /'last_backup_duration_ms','1234','kolecion_db\.dump'/);
  const skipped = backupMetaSql({
    last_backup_at: '', last_backup_size_bytes: '', last_backup_duration_ms: '',
  });
  assert.equal(skipped, '');
  const script = read('scripts/backup-db.mjs');
  assert.match(script, /last_backup_size_bytes: mainBackupName && mainBackupSizeBytes/);
  assert.match(script, /last_backup_duration_ms: mainBackupName && mainBackupDurationMs/);
  assert.match(script, /mainBackupDurationMs = Date\.now\(\) - dumpStartedAt/);
});

test('getSystemStatus 帶 database 與備份大小；容量查詢失敗只降級該區塊', async () => {
  const status = await getSystemStatus({ db: capacityDb(), env: {} });
  assert.equal(status.database.totalBytes, 10000);
  assert.equal(status.database.bytea.sharePercent, 50);
  assert.equal(status.backup.sizeBytes, 2048);
  assert.equal(status.backup.durationMs, 1234);
  assert.ok(!status.errors.includes('database'));

  const degraded = await getSystemStatus({ db: capacityDb({ failDatabase: true }), env: {} });
  assert.equal(degraded.database, null);
  assert.ok(degraded.errors.includes('database'));
  assert.ok(Array.isArray(degraded.jobs), '其他區塊不受容量查詢失敗影響');
});

test('前端顯示容量與備份大小，/api/health 不暴露', () => {
  const page = read('src/components/HrSystemStatus.jsx');
  assert.match(page, /data\.database/);
  assert.match(page, /largestTables/);
  assert.match(page, /bytea\?\.tables/);
  assert.match(page, /formatBytes\(data\.backup\.sizeBytes\)/);
  assert.match(page, /formatDuration\(data\.backup\.durationMs\)/);
  for (const lang of ['zh', 'en', 'tl']) assert.ok(page.includes(`${lang}: {`), lang);
  const health = read('src/app/api/health/route.js');
  assert.doesNotMatch(health, /pg_database_size|pg_total_relation_size|databaseSummary|sizeBytes|BYTEA/);
  const route = read('src/app/api/hr/system-status/route.js');
  assert.match(route, /principal\?\.role !== 'admin'/, '容量只給管理員系統狀態頁');
});

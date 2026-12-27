import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  planSchemaMigrations,
  runSchemaMigrations,
  schemaMigrationChecksum,
  validateSchemaMigrations,
} from '../src/lib/schema-migration-runner.js';
import { SCHEMA_MIGRATIONS } from '../src/lib/schema-migrations/index.js';

const quiet = { log() {}, error() {} };
const baseline = { version: 1, name: '0001_baseline_ensure_schema', baseline: true, sql: '' };

// 假 PostgreSQL：只模擬 runner 用到的語句，重點是交易語意——BEGIN 時快照、
// ROLLBACK 還原，讓「失敗不留半套」能被驗證，而不是只看呼叫順序。
function fakeDb({ tables = [], columns = [] } = {}) {
  const state = {
    tables: new Set(tables),
    columns: new Set(columns),
    applied: new Map(),
    executedSql: [],
    events: [],
    connects: 0,
  };
  let snapshot = null;
  const client = {
    query: async (sql, params = []) => {
      const text = sql.trim();
      state.events.push(text.split(/\s+/).slice(0, 2).join(' '));
      if (/^SELECT pg_advisory_(un)?lock/.test(text)) return { rows: [] };
      if (/to_regclass/.test(text)) {
        return { rows: [{ reg: state.tables.has('hr_employers') ? 'hr_employers' : null }] };
      }
      if (/^CREATE TABLE IF NOT EXISTS public\.schema_migrations/.test(text)) {
        state.tables.add('schema_migrations');
        return { rows: [] };
      }
      if (/^SELECT version, name, checksum, baseline FROM public\.schema_migrations/.test(text)) {
        return { rows: [...state.applied.values()].sort((a, b) => a.version - b.version) };
      }
      if (text === 'BEGIN') {
        snapshot = { columns: new Set(state.columns), applied: new Map(state.applied) };
        return { rows: [] };
      }
      if (text === 'COMMIT') { snapshot = null; return { rows: [] }; }
      if (text === 'ROLLBACK') {
        if (snapshot) { state.columns = snapshot.columns; state.applied = snapshot.applied; snapshot = null; }
        return { rows: [] };
      }
      if (/^SET LOCAL lock_timeout/.test(text)) return { rows: [] };
      if (/^INSERT INTO public\.schema_migrations/.test(text)) {
        const [version, name, checksum, isBaseline] = params;
        if (state.applied.has(version)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
        state.applied.set(version, { version, name, checksum, baseline: isBaseline });
        return { rows: [] };
      }
      // 其餘視為 migration 本體 DDL。
      state.executedSql.push(text);
      if (/FAIL_ME/.test(text)) throw Object.assign(new Error('column "source" does not exist'), { code: '42703' });
      const addColumn = text.match(/ADD COLUMN IF NOT EXISTS (\w+)/i);
      if (addColumn) state.columns.add(addColumn[1]);
      return { rows: [] };
    },
    release: () => state.events.push('release'),
  };
  return { state, connect: async () => { state.connects += 1; return client; } };
}

test('註冊表合法：0001 是 baseline、編號遞增', () => {
  assert.equal(validateSchemaMigrations(SCHEMA_MIGRATIONS), SCHEMA_MIGRATIONS);
  assert.equal(SCHEMA_MIGRATIONS[0].version, 1);
  assert.equal(SCHEMA_MIGRATIONS[0].baseline, true);
  assert.equal(SCHEMA_MIGRATIONS[0].sql, '');
});

test('舊 schema 升級模擬：baseline 只標記不跑 DDL，新編號在交易內套用，第二次啟動冪等跳過', async () => {
  // 正式站現況：核心表已存在、還沒有新欄位、沒有 schema_migrations。
  const db = fakeDb({ tables: ['hr_employers', 'hr_cases'], columns: ['id', 'stage'] });
  const migrations = [
    baseline,
    { version: 2, name: '0002_cases_note', sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS note TEXT' },
  ];
  const first = await runSchemaMigrations({ db, migrations, log: quiet });
  assert.equal(first.preExisting, true);
  assert.deepEqual(first.applied, [1, 2]);
  assert.deepEqual(db.state.executedSql, ['ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS note TEXT'],
    'baseline 不執行 SQL，舊 DDL 不重跑');
  assert.ok(db.state.columns.has('note'));
  assert.equal(db.state.applied.get(1).baseline, true);
  assert.equal(db.state.applied.get(2).checksum, schemaMigrationChecksum(migrations[1]));
  const begin = db.state.events.indexOf('BEGIN');
  const commit = db.state.events.lastIndexOf('COMMIT');
  assert.ok(begin >= 0 && commit > begin, 'DDL 與紀錄列在同一個交易');

  const second = await runSchemaMigrations({ db, migrations, log: quiet });
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, [1, 2]);
  assert.equal(db.state.executedSql.length, 1, '已套用的不重跑');
});

test('全新資料庫首次啟動：紀錄表＋baseline 標記＋0002/0003 presence＋0004 冪等全新表', async () => {
  const db = fakeDb();
  const result = await runSchemaMigrations({ db, migrations: SCHEMA_MIGRATIONS, log: quiet });
  assert.equal(result.preExisting, false);
  assert.deepEqual(result.applied, [1, 2, 3, 4]);
  assert.equal(db.state.executedSql.length, 3, '只有 0002/0003/0004 的全新表 DDL，baseline 不跑 SQL');
  assert.match(db.state.executedSql[0], /CREATE TABLE IF NOT EXISTS hr_member_presence/);
  assert.match(db.state.executedSql[1], /CREATE TABLE IF NOT EXISTS hr_member_presence_daily/);
  assert.match(db.state.executedSql[2], /CREATE TABLE IF NOT EXISTS hr_idempotency_keys/);
  assert.match(db.state.executedSql[2], /hr_chat_messages_client_msg_unique/);
  assert.ok(db.state.tables.has('schema_migrations'));
});

test('單支失敗：交易 rollback、後續編號不跑、錯誤丟回；修好同一支可重試接續', async () => {
  const db = fakeDb({ tables: ['hr_employers', 'hr_cases'] });
  const broken = [
    baseline,
    { version: 2, name: '0002_ok', sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS note TEXT' },
    { version: 3, name: '0003_broken', sql: 'UPDATE hr_cases SET FAIL_ME = 1' },
    { version: 4, name: '0004_later', sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS later TEXT' },
  ];
  await assert.rejects(runSchemaMigrations({ db, migrations: broken, log: quiet }), error => {
    assert.equal(error.code, '42703');
    assert.deepEqual(error.schemaMigration.applied, [1, 2]);
    assert.equal(error.schemaMigration.version, 3);
    return true;
  });
  assert.deepEqual([...db.state.applied.keys()], [1, 2], '失敗的編號不留紀錄');
  assert.ok(!db.state.columns.has('later'), '相依的後續編號不跑');

  const fixed = broken.map(migration => migration.version === 3
    ? { ...migration, sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS fixed TEXT' }
    : migration);
  const retry = await runSchemaMigrations({ db, migrations: fixed, log: quiet });
  assert.deepEqual(retry.applied, [3, 4]);
  assert.deepEqual(retry.skipped, [1, 2]);
  assert.equal(db.state.executedSql.filter(sql => sql.includes('note')).length, 1, '已套用的不因重試重跑');
});

test('已套用的 migration 被改內容：checksum 漂移報錯、不重跑 DDL', async () => {
  const db = fakeDb({ tables: ['hr_employers', 'hr_cases'] });
  const original = [baseline, { version: 2, name: '0002_note', sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS note TEXT' }];
  await runSchemaMigrations({ db, migrations: original, log: quiet });
  const edited = [baseline, { ...original[1], sql: 'ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS note INTEGER' }];
  await assert.rejects(runSchemaMigrations({ db, migrations: edited, log: quiet }),
    error => error.code === 'SCHEMA_MIGRATION_DRIFT');
  assert.equal(db.state.executedSql.length, 1);
});

test('資料庫有程式沒有的版本（回退部署）：只警告不擋，baseline 照常標記', async () => {
  const db = fakeDb({ tables: ['hr_employers'] });
  db.state.tables.add('schema_migrations');
  db.state.applied.set(99, { version: 99, name: '0099_future', checksum: 'x', baseline: false });
  const result = await runSchemaMigrations({ db, migrations: [baseline], log: quiet });
  assert.deepEqual(result.applied, [1]);
  assert.deepEqual(result.unknownApplied, [99]);
  assert.ok(db.state.applied.has(99), '不刪未知版本的紀錄');
});

test('註冊表驗證在進資料庫前擋下：重複編號、CONCURRENTLY、交易控制、baseline 帶 SQL、空 SQL', async () => {
  const db = fakeDb();
  const invalid = [
    [baseline, { version: 1, name: '0001_dup', sql: 'SELECT 1' }],
    [baseline, { version: 3, name: '0003_skip_ok_but', sql: 'SELECT 1' }, { version: 2, name: '0002_back', sql: 'SELECT 1' }],
    [baseline, { version: 2, name: '0002_idx', sql: 'CREATE INDEX CONCURRENTLY i ON hr_cases(id)' }],
    [baseline, { version: 2, name: '0002_tx', sql: 'BEGIN; SELECT 1; COMMIT' }],
    [{ ...baseline, sql: 'CREATE TABLE hr_employers (id BIGSERIAL)' }],
    [baseline, { version: 2, name: '0002_empty', sql: '  ' }],
  ];
  for (const migrations of invalid) {
    await assert.rejects(runSchemaMigrations({ db, migrations, log: quiet }));
  }
  assert.equal(db.state.connects, 0, '驗證失敗不碰資料庫');
});

test('planSchemaMigrations 分出待套用／跳過／漂移／未知版本', () => {
  const migrations = [baseline, { version: 2, name: '0002_note', sql: 'SELECT 2' }, { version: 3, name: '0003_more', sql: 'SELECT 3' }];
  const plan = planSchemaMigrations([
    { version: 1, checksum: schemaMigrationChecksum(baseline) },
    { version: 2, checksum: 'tampered' },
    { version: 7, checksum: 'future' },
  ], migrations);
  assert.deepEqual(plan.pending.map(migration => migration.version), [3]);
  assert.deepEqual(plan.skipped, [1]);
  assert.deepEqual(plan.drift.map(item => item.version), [2]);
  assert.deepEqual(plan.unknownApplied, [7]);
});

test('啟動整合：schema-migrations 是最後一步（ensure 之後），文件立了先加後用與 watermark 規矩', () => {
  const srcDir = fileURLToPath(new URL('../src', import.meta.url));
  const registry = readFileSync(join(srcDir, 'lib/hr-migrations.js'), 'utf8');
  assert.ok(registry.indexOf("'schema-normalize'") < registry.indexOf("'schema-migrations'"),
    '編號 migration 必須在 ensure 步驟之後');
  assert.match(registry, /runSchemaMigrations\(\{ db: pool, migrations: SCHEMA_MIGRATIONS \}\)/);
  const docs = readFileSync(fileURLToPath(new URL('../docs/SCHEMA_MIGRATIONS.md', import.meta.url)), 'utf8');
  for (const marker of ['先加後用', '分兩次部署', 'watermark', 'SAVEPOINT', 'baseline 不執行任何 SQL']) {
    assert.ok(docs.includes(marker), marker);
  }
});

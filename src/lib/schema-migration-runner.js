// 版本化 DDL migration runner（盲點 18）。
//
// 背景：啟動遷移原本只有 hr-migrations.js 的 41 步 ensure*Schema，每次開機
// 全跑、沒有版本號；2026-12-23（#305）backfill 先於建欄位打掛正式站，
// #306/#307 才把每步隔離。這支 runner 在既有 ensure 步驟「之後」疊加一層
// 編號 migration（src/lib/schema-migrations/），不取代、不重跑舊 DDL：
//   - 首次啟動只建 public.schema_migrations 紀錄表，並把 0001 baseline
//     標記為已套用（baseline 不執行任何 SQL，現況就是 baseline）。
//   - 之後的新 DDL 一支一個編號檔，依序、各自一個交易套用，套用成功才
//     在同一個交易寫紀錄；已套用的跳過（冪等），內容被改過（checksum
//     不符）直接報錯、不重跑。
//   - 單支失敗：交易 rollback、後面的編號不跑（可能相依），錯誤丟回
//     啟動步驟層標記失敗並重試；其餘 ensure 步驟已完成，app 照常啟動，
//     不會因為一支新 DDL 失敗整站讀不到資料。
//
// 注意 public.schema_migrations 與 hr_archive.schema_migrations 不同：
// 後者是別的專案留下的封存表（見 docs/DATABASE_SCHEMA.md），不要混用。
// 規矩（先加後用分兩次部署、backfill watermark＋savepoint 等）見
// docs/SCHEMA_MIGRATIONS.md。
import { createHash } from 'node:crypto';

export const SCHEMA_MIGRATION_LOCK_KEY = 727403; // 與 trigger 727401、啟動步驟 727402 錯開

export const CREATE_SCHEMA_MIGRATIONS_SQL = `CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  baseline BOOLEAN NOT NULL DEFAULT FALSE,
  execution_ms INTEGER,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export function schemaMigrationChecksum(migration) {
  return createHash('sha256')
    .update(`${migration.version}\n${migration.name}\n${migration.sql || ''}`)
    .digest('hex');
}

// 進資料庫前先驗證註冊表：編號嚴格遞增不重複、baseline 只能是第一支且
// 不帶 SQL、一般 migration 必須有 SQL，且不能夾帶交易控制或 CONCURRENTLY
//（CREATE INDEX CONCURRENTLY 不能在交易裡跑，會讓整支 migration 失敗）。
export function validateSchemaMigrations(migrations) {
  if (!Array.isArray(migrations) || !migrations.length) {
    throw new Error('schema migrations registry is empty');
  }
  let previous = 0;
  migrations.forEach((migration, index) => {
    const { version, name, sql, baseline } = migration || {};
    if (!Number.isInteger(version) || version <= 0) {
      throw new Error(`schema migration #${index} has invalid version: ${version}`);
    }
    if (version <= previous) {
      throw new Error(`schema migration versions must strictly increase: ${previous} then ${version}`);
    }
    previous = version;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(name || '')) {
      throw new Error(`schema migration ${version} has invalid name: ${name}`);
    }
    if (baseline) {
      if (index !== 0) throw new Error(`only the first schema migration may be baseline: ${name}`);
      if (sql) throw new Error(`baseline schema migration must not carry SQL: ${name}`);
      return;
    }
    if (typeof sql !== 'string' || !sql.trim()) {
      throw new Error(`schema migration ${version} (${name}) has empty SQL`);
    }
    if (/\bCONCURRENTLY\b/i.test(sql)) {
      throw new Error(`schema migration ${version} (${name}) uses CONCURRENTLY, which cannot run in a transaction`);
    }
    if (/(^|;)\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql)) {
      throw new Error(`schema migration ${version} (${name}) must not contain transaction control; the runner owns the transaction`);
    }
  });
  return migrations;
}

// 純函式規劃：對照已套用紀錄，分出待套用／已跳過／內容漂移／資料庫有但
// 程式沒有的版本（程式回退時會出現，只警告不擋，見 runner）。
export function planSchemaMigrations(appliedRows, migrations) {
  validateSchemaMigrations(migrations);
  const appliedByVersion = new Map((appliedRows || []).map(row => [Number(row.version), row]));
  const pending = [];
  const skipped = [];
  const drift = [];
  for (const migration of migrations) {
    const row = appliedByVersion.get(migration.version);
    if (!row) { pending.push(migration); continue; }
    const checksum = schemaMigrationChecksum(migration);
    if (row.checksum && row.checksum !== checksum) {
      drift.push({ version: migration.version, name: migration.name, recordedChecksum: row.checksum, currentChecksum: checksum });
    } else {
      skipped.push(migration.version);
    }
  }
  const known = new Set(migrations.map(migration => migration.version));
  const unknownApplied = [...appliedByVersion.keys()].filter(version => !known.has(version)).sort((a, b) => a - b);
  return { pending, skipped, drift, unknownApplied };
}

// db: pg Pool（要有 connect()）。回傳 { applied, skipped, unknownApplied,
// preExisting }；preExisting 表示套用前核心表已存在（正式站舊 schema），
// baseline 只是標記現況。失敗時丟出原錯誤（附 schemaMigration 明細），
// 由呼叫端（啟動步驟）決定重試與 readiness 標記，runner 本身不吞錯誤。
export async function runSchemaMigrations({ db, migrations, log = console }) {
  validateSchemaMigrations(migrations);
  const client = await db.connect();
  const appliedNow = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_MIGRATION_LOCK_KEY]);
    try {
      const existing = await client.query("SELECT to_regclass('public.hr_employers') AS reg");
      const preExisting = Boolean(existing.rows?.[0]?.reg);
      await client.query(CREATE_SCHEMA_MIGRATIONS_SQL);
      const appliedRows = (await client.query(
        'SELECT version, name, checksum, baseline FROM public.schema_migrations ORDER BY version',
      )).rows || [];
      const plan = planSchemaMigrations(appliedRows, migrations);
      if (plan.unknownApplied.length) {
        // 程式比資料庫舊（回退部署）：新 schema 依「先加後用」規矩應向後
        // 相容，只警告、不擋啟動，也不要刪紀錄假裝沒套用過。
        log.error(JSON.stringify({ event: 'schema_migration_unknown_applied', versions: plan.unknownApplied }));
      }
      if (plan.drift.length) {
        const error = new Error(`schema migration checksum drift: ${plan.drift.map(item => item.version).join(', ')} (applied migrations must never be edited; add a new numbered migration instead)`);
        error.code = 'SCHEMA_MIGRATION_DRIFT';
        error.schemaMigration = { drift: plan.drift, applied: appliedNow, skipped: plan.skipped };
        log.error(JSON.stringify({ event: 'schema_migration_drift', drift: plan.drift }));
        throw error;
      }
      for (const migration of plan.pending) {
        const started = Date.now();
        try {
          await client.query('BEGIN');
          // 拿不到鎖就快速失敗重試，不要在啟動時無限等正式站的長交易。
          await client.query("SET LOCAL lock_timeout = '5s'");
          if (!migration.baseline) await client.query(migration.sql);
          await client.query(
            'INSERT INTO public.schema_migrations(version, name, checksum, baseline, execution_ms) VALUES($1,$2,$3,$4,$5)',
            [migration.version, migration.name, schemaMigrationChecksum(migration), Boolean(migration.baseline), Date.now() - started],
          );
          await client.query('COMMIT');
        } catch (error) {
          try { await client.query('ROLLBACK'); } catch { /* 連線已斷時交易自動 rollback */ }
          log.error(JSON.stringify({
            event: 'schema_migration_failed', version: migration.version, name: migration.name,
            code: error?.code || error?.name || 'Error', message: error?.message || '',
          }));
          error.schemaMigration = { version: migration.version, name: migration.name, applied: appliedNow, skipped: plan.skipped };
          throw error;
        }
        appliedNow.push(migration.version);
        log.log(JSON.stringify({
          event: migration.baseline ? 'schema_migration_baseline' : 'schema_migration_applied',
          version: migration.version, name: migration.name, preExisting, ms: Date.now() - started,
        }));
      }
      log.log(JSON.stringify({ event: 'schema_migrations_done', applied: appliedNow, skipped: plan.skipped }));
      return { applied: appliedNow, skipped: plan.skipped, unknownApplied: plan.unknownApplied, preExisting };
    } finally {
      try { await client.query('SELECT pg_advisory_unlock($1)', [SCHEMA_MIGRATION_LOCK_KEY]); } catch { /* 連線關閉時鎖會自動釋放 */ }
    }
  } finally {
    client.release?.();
  }
}

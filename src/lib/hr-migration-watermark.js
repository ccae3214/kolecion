// 一次性 migration 水位（hr_migration_watermarks）：跑完記錄 key＋version，
// 之後啟動只查水位、不再重跑。content-refresh 先用了這個模式（hr-tc-course-refresh-store），
// 取證 backfill 與字卡合併比照（第二輪第 2 項）：重跑會把更正撤銷的紀錄「復活」、
// 或讓字卡合併在相同列上撞 UNIQUE，所以只能跑一次。
// run: (sql, params) => Promise<{ rows }>（pool.query 或 transaction client.query 都可）。
//
// 第四輪第 16 項版本化紀錄：
//   - VERSIONED_MIGRATIONS 是已知一次性遷移的註冊表（key＋目前版本），
//     系統狀態頁用它對照水位，顯示已套用／待套用，不再只有跑過的才看得到。
//   - hr_migration_history 追加保存每一次套用（key、version、狀態、耗時、
//     明細、時間），水位表只留最新版本，歷史不被覆寫；失敗也記一列。
// 新增一次性遷移時：在註冊表加一列，執行處用 runVersionedMigration 包裝。

export const VERSIONED_MIGRATIONS = [
  { key: 'data-fix:hide-taiwan-agency-steps', version: '1' },
  { key: 'data-fix:close-cases-of-cancelled-orders', version: '1' },
  { key: 'data-fix:reopen-auto-closed-not-arrived', version: '1' },
  { key: 'tc-course-content-refresh', version: '2026-12-20-livelier-sentences-v1' },
  { key: 'tc-flashcard-merge', version: '2026-12-22-word-key-v1' },
  { key: 'tc-cert-record-backfill', version: '2026-12-22-five-sources-v1' },
  { key: 'tc-case-cert-projection', version: '2026-12-22-readonly-projection-v1' },
  { key: 'steps-single-source', version: '2026-12-22-worker-source-v1' },
];

export const CREATE_WATERMARKS_SQL = `CREATE TABLE IF NOT EXISTS hr_migration_watermarks (
  key TEXT PRIMARY KEY,
  version TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export const CREATE_MIGRATION_HISTORY_SQL = `CREATE TABLE IF NOT EXISTS hr_migration_history (
  id BIGSERIAL PRIMARY KEY,
  key TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','failed')),
  detail TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export async function ensureMigrationWatermarks(run) {
  await run(CREATE_WATERMARKS_SQL);
  await run(CREATE_MIGRATION_HISTORY_SQL);
  await run('CREATE INDEX IF NOT EXISTS hr_migration_history_key_id ON hr_migration_history(key, id DESC)');
}

// 水位已是這個版本＝跑過了，呼叫端跳過。表還沒建時先建（冪等）。
export async function migrationWatermarkDone(run, key, version) {
  await ensureMigrationWatermarks(run);
  const rows = (await run('SELECT version FROM hr_migration_watermarks WHERE key=$1', [key])).rows || [];
  return rows[0]?.version === version;
}

export async function markMigrationWatermark(run, key, version, detail = '', { durationMs = null } = {}) {
  await ensureMigrationWatermarks(run);
  await run(`INSERT INTO hr_migration_watermarks(key, version, detail) VALUES($1,$2,$3)
    ON CONFLICT(key) DO UPDATE SET version=EXCLUDED.version, detail=EXCLUDED.detail, applied_at=NOW()`,
  [key, version, detail]);
  await recordMigrationHistory(run, { key, version, status: 'applied', detail, durationMs });
}

// 歷史只追加；記錄失敗不擋遷移本身（水位才是判斷依據）。
export async function recordMigrationHistory(run, { key, version = '', status = 'applied', detail = '', durationMs = null } = {}) {
  try {
    await run(CREATE_MIGRATION_HISTORY_SQL);
    await run(`INSERT INTO hr_migration_history(key,version,status,detail,duration_ms) VALUES($1,$2,$3,$4,$5)`,
      [key, version, status, String(detail).slice(0, 500), durationMs]);
  } catch { /* 歷史記錄失敗不影響遷移 */ }
}

// 版本化一次性遷移的標準跑法：水位已到版就跳過（回 {skipped:true}），
// 否則執行 fn（回傳明細字串或物件）、寫水位＋歷史；失敗記歷史後把錯誤丟回去。
export async function runVersionedMigration(run, { key, version }, fn) {
  if (await migrationWatermarkDone(run, key, version)) return { skipped: true };
  const started = Date.now();
  try {
    const detail = await fn();
    const detailText = typeof detail === 'string' ? detail
      : detail && typeof detail === 'object' ? JSON.stringify(detail).slice(0, 500) : '';
    await markMigrationWatermark(run, key, version, detailText, { durationMs: Date.now() - started });
    return { skipped: false, detail: detailText };
  } catch (error) {
    await recordMigrationHistory(run, {
      key, version, status: 'failed',
      detail: String(error?.code || error?.name || 'Error').slice(0, 200),
      durationMs: Date.now() - started,
    });
    throw error;
  }
}

// 註冊表對照水位：每項標 applied（水位版本相同）／outdated（有水位但版本不同）
// ／pending（還沒跑過）。watermarks: [{key, version, appliedAt}]。
export function migrationRegistryStatus(watermarks = [], registry = VERSIONED_MIGRATIONS) {
  const byKey = new Map((watermarks || []).map(row => [row.key, row]));
  return registry.map(item => {
    const row = byKey.get(item.key);
    return {
      key: item.key,
      expectedVersion: item.version,
      appliedVersion: row?.version || '',
      appliedAt: row?.appliedAt || row?.applied_at || null,
      state: !row ? 'pending' : row.version === item.version ? 'applied' : 'outdated',
    };
  });
}

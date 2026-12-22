// 一次性 migration 水位（hr_migration_watermarks）：跑完記錄 key＋version，
// 之後啟動只查水位、不再重跑。content-refresh 先用了這個模式（hr-tc-course-refresh-store），
// 取證 backfill 與字卡合併比照（第二輪第 2 項）：重跑會把更正撤銷的紀錄「復活」、
// 或讓字卡合併在相同列上撞 UNIQUE，所以只能跑一次。
// run: (sql, params) => Promise<{ rows }>（pool.query 或 transaction client.query 都可）。

export const CREATE_WATERMARKS_SQL = `CREATE TABLE IF NOT EXISTS hr_migration_watermarks (
  key TEXT PRIMARY KEY,
  version TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export async function ensureMigrationWatermarks(run) {
  await run(CREATE_WATERMARKS_SQL);
}

// 水位已是這個版本＝跑過了，呼叫端跳過。表還沒建時先建（冪等）。
export async function migrationWatermarkDone(run, key, version) {
  await ensureMigrationWatermarks(run);
  const rows = (await run('SELECT version FROM hr_migration_watermarks WHERE key=$1', [key])).rows || [];
  return rows[0]?.version === version;
}

export async function markMigrationWatermark(run, key, version, detail = '') {
  await ensureMigrationWatermarks(run);
  await run(`INSERT INTO hr_migration_watermarks(key, version, detail) VALUES($1,$2,$3)
    ON CONFLICT(key) DO UPDATE SET version=EXCLUDED.version, detail=EXCLUDED.detail, applied_at=NOW()`,
  [key, version, detail]);
}

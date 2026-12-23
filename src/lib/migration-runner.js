// 啟動遷移的通用執行器：用 PostgreSQL advisory lock 排隊，依序執行各步驟，連線失敗時重試。
// 不依賴專案內其他模組，方便單獨測試；實際的步驟清單在 hr-migrations.js。
export const MIGRATION_LOCK_KEY = 727402; // 任意固定整數；和 hr-access.js 裡 trigger 用的 727401 錯開

async function runOnce({ db, steps, log }) {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    const started = Date.now();
    const failed = [];
    for (const [name, run] of steps) {
      const at = Date.now();
      try {
        // 傳入持有 advisory lock 的同一 client，core step 在其上開交易（盲點10）。
        await run(client);
        log.log(JSON.stringify({ event: 'hr_migration_step', step: name, ms: Date.now() - at }));
      } catch (error) {
        // 單一步驟失敗不能擋住後面的步驟：2026-12-23 事故就是 core 一步失敗，
        // 後面訓練中心等 schema 全部沒跑，畫面整頁讀不到資料。
        // 記錄失敗、繼續跑其餘步驟；失敗步驟由外層重試（migrateOnce 會清掉失敗記錄）。
        failed.push(name);
        log.error(JSON.stringify({ event: 'hr_migration_step_failed', step: name, code: error?.code || error?.name || 'Error', message: error?.message || '' }));
      }
    }
    log.log(JSON.stringify({ event: 'hr_migrations_done', ms: Date.now() - started, failed }));
    return failed;
  } finally {
    try { await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]); } catch { /* 連線關閉時鎖會自動釋放 */ }
    client.release();
  }
}

export async function runMigrationSteps({ db, steps, attempts = 5, delayMs = 3000, log = console, onResult }) {
  let lastFailed = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const failed = await runOnce({ db, steps, log });
      lastFailed = failed;
      if (!failed.length) { onResult?.({ ok: true, failed: [] }); return true; }
      log.error(JSON.stringify({ event: 'hr_migration_failed', attempt, attempts, failed }));
    } catch (error) {
      lastFailed = steps.map(([name]) => name);
      log.error(JSON.stringify({ event: 'hr_migration_failed', attempt, attempts, code: error?.code || error?.name || 'Error', message: error?.message || '' }));
    }
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  // 最近一次 migration 結果給 readiness 用（/api/health，系統盲點 3）。
  onResult?.({ ok: false, failed: lastFailed });
  return false;
}

// Readiness（系統盲點 3）：登入頁 200 不代表資料讀得到。
// /api/health 用這裡的狀態回答「這個行程是否真的能服務」：
// DB SELECT 1 通、且最近一次啟動 migration 全部成功，才算 ready。
// 狀態放 globalThis：Next.js 把 instrumentation 與 API route 分開打包，
// 模組變數不共用（同 migrate-once.js 的理由）。
const state = (globalThis.__hrReadinessState ||= {
  migrations: 'pending', // pending | running | ok | failed | skipped
  failedSteps: 0,
  startedAt: null,
  finishedAt: null,
});

export function markMigrationsRunning() {
  state.migrations = 'running';
  state.failedSteps = 0;
  state.startedAt = new Date().toISOString();
  state.finishedAt = null;
}

export function markMigrationsFinished({ ok, failed = [] } = {}) {
  state.migrations = ok ? 'ok' : 'failed';
  state.failedSteps = Array.isArray(failed) ? failed.length : 0;
  state.finishedAt = new Date().toISOString();
}

// HR_STARTUP_MIGRATIONS=off 是緊急開關：刻意略過時不擋 readiness
// （否則止血開關一開、deploy 健康檢查永遠失敗），但狀態明說 skipped，不假裝 ok。
export function markMigrationsSkipped() {
  state.migrations = 'skipped';
  state.failedSteps = 0;
  state.finishedAt = new Date().toISOString();
}

export function getMigrationState() {
  return { ...state };
}

// 測試用：回到初始狀態。
export function resetReadinessState() {
  state.migrations = 'pending';
  state.failedSteps = 0;
  state.startedAt = null;
  state.finishedAt = null;
}

const READY_MIGRATION_STATES = new Set(['ok', 'skipped']);

// queryFn(sql) 需回傳 Promise；逾時視為 DB 不通（健康檢查不能被卡住的查詢拖住）。
// 回傳只含粗粒度狀態，不含 error message / code / 步驟名稱——這是公開 endpoint。
export async function checkReadiness({ queryFn, timeoutMs = 3000, migrationState = getMigrationState() } = {}) {
  let db = 'ok';
  let timer;
  try {
    await Promise.race([
      queryFn('SELECT 1'),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('readiness_db_timeout')), timeoutMs); }),
    ]);
  } catch {
    db = 'error';
  } finally {
    clearTimeout(timer);
  }
  const migrations = migrationState.migrations;
  const ready = db === 'ok' && READY_MIGRATION_STATES.has(migrations);
  return {
    ready,
    status: ready ? 'ok' : 'not_ready',
    db,
    migrations,
    ...(migrations === 'failed' ? { failedSteps: migrationState.failedSteps } : {}),
  };
}

// 資料庫連線池設定。以前完全沒設 timeout：連線池用完時請求會無限等待、
// 某個查詢卡住也不會被中斷，請求會一路堆積。可用環境變數調整；數值 0 代表不限制。
const numberFromEnv = (value, fallback) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
};

export function poolOptions(env = process.env) {
  return {
    // 等不到連線就報錯，不要無限等待（預設 10 秒）
    connectionTimeoutMillis: numberFromEnv(env.DB_CONNECTION_TIMEOUT_MS, 10_000),
    // 單一 SQL 執行太久就由資料庫中斷（預設 120 秒，留給建立索引等結構更新；0 = 不限制）
    statement_timeout: numberFromEnv(env.DB_STATEMENT_TIMEOUT_MS, 120_000),
    // 同時連線上限（pg 預設也是 10）
    max: Math.max(1, numberFromEnv(env.DB_POOL_MAX, 10)),
    idleTimeoutMillis: 30_000,
  };
}

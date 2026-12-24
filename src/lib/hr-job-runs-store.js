// 背景工作執行紀錄（第四輪第 12 項）：每個 job 跑完都留一列，管理員在「系統狀態」
// 一頁看得到 last-run／成功／失敗／寄送數，不再只靠 console.error。
// 原則：記錄失敗絕不影響 job 本身（insert/update 失敗就吞掉，job 照跑、錯誤照丟）。
import pool from '@/lib/db';
import { migrateOnce } from './migrate-once.js';

// 已知 job 清單（系統狀態頁固定列出，沒跑過的顯示「尚未執行」）。
export const KNOWN_JOBS = [
  'startup-migrations',
  'notification-outbox',
  'expiry-reminders',
  'schedule-reminders',
  'tc-reminders',
  'training-status',
  'document-checks',
  'data-retention',
  'backup-heartbeat',
  'drift-check',
  // 主 GET 耗時／payload 彙總（盲點 19）：每分鐘最多一筆，不是背景 job 本身。
  'main-get-metrics',
];

export function ensureJobRunsSchema(db = pool) {
  return migrateOnce('job-runs', async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS hr_job_runs (
      id BIGSERIAL PRIMARY KEY,
      job_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','failed','skipped')),
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ,
      duration_ms INTEGER,
      sent_count INTEGER,
      detail TEXT NOT NULL DEFAULT '',
      error_code TEXT NOT NULL DEFAULT ''
    )`);
    await db.query('CREATE INDEX IF NOT EXISTS hr_job_runs_job_id ON hr_job_runs(job_name, id DESC)');
    await db.query('CREATE INDEX IF NOT EXISTS hr_job_runs_started ON hr_job_runs(started_at)');
    // 系統層級的單值紀錄（例如最後備份時間，備份腳本寫入）。
    await db.query(`CREATE TABLE IF NOT EXISTS hr_system_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  });
}

// 從 job 回傳值抽寄送／處理數與安全摘要（只留數字欄位，不存訊息內容）。
export function summarizeJobResult(result) {
  if (typeof result === 'number' && Number.isFinite(result)) return { sent: result, detail: '' };
  if (!result || typeof result !== 'object') return { sent: null, detail: '' };
  const sent = [result.sent, result.sentCount, result.processed]
    .find(value => typeof value === 'number' && Number.isFinite(value));
  const numbers = {};
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'number' && Number.isFinite(value)) numbers[key] = value;
    else if (typeof value === 'boolean') numbers[key] = value;
  }
  if (typeof result.skipped === 'string' && result.skipped) numbers.skipped = result.skipped;
  return { sent: sent ?? null, detail: Object.keys(numbers).length ? JSON.stringify(numbers).slice(0, 500) : '' };
}

const safeErrorCode = error => String(error?.code || error?.name || 'Error').slice(0, 80);

/**
 * 跑一個 job 並記錄結果。fn 丟錯時先記 failed 再把錯誤丟回去（呼叫端原本的 catch 不變）。
 * deps.db 可注入測試用的假 pool（query 回 { rows }）。
 */
export async function recordJobRun(jobName, fn, { db = pool } = {}) {
  const started = Date.now();
  let runId = null;
  try {
    await ensureJobRunsSchema(db);
    const inserted = await db.query(
      "INSERT INTO hr_job_runs(job_name,status) VALUES($1,'running') RETURNING id", [jobName]);
    runId = inserted.rows?.[0]?.id ?? null;
    // 保留期由資料保留政策統一管理（hr-retention.js，job 紀錄 180 天），不在這裡刪。
  } catch { /* 記錄失敗不擋 job */ }
  const finish = async (status, { sent = null, detail = '', errorCode = '' } = {}) => {
    if (!runId) return;
    try {
      await db.query(`UPDATE hr_job_runs SET status=$2,finished_at=NOW(),duration_ms=$3,sent_count=$4,detail=$5,error_code=$6
        WHERE id=$1`, [runId, status, Date.now() - started, sent, detail, errorCode]);
    } catch { /* 同上 */ }
  };
  try {
    const result = await fn();
    const { sent, detail } = summarizeJobResult(result);
    await finish(result?.skipped ? 'skipped' : 'success', { sent, detail });
    return result;
  } catch (error) {
    await finish('failed', { errorCode: safeErrorCode(error) });
    throw error;
  }
}

// 記錄一筆已完成的結果（啟動遷移用：執行器本身不走 recordJobRun 的 fn 包裝時）。
export async function recordJobOutcome(jobName, { ok, durationMs = null, sent = null, detail = '', errorCode = '' } = {}, { db = pool } = {}) {
  try {
    await ensureJobRunsSchema(db);
    await db.query(`INSERT INTO hr_job_runs(job_name,status,finished_at,duration_ms,sent_count,detail,error_code)
      VALUES($1,$2,NOW(),$3,$4,$5,$6)`,
    [jobName, ok ? 'success' : 'failed', durationMs, sent, String(detail).slice(0, 500), String(errorCode).slice(0, 80)]);
  } catch { /* 記錄失敗不影響啟動 */ }
}

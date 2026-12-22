// 資料保留清理 job（第四輪第 16 項）：政策在 hr-retention.js。
// 每日檢查、每月執行一次（閘門看 hr_system_meta 的上次完成時間）；
// 第一次只計數標記，30 天後才真的刪。執行紀錄走 recordJobRun，
// 系統狀態頁看得到上次跑了什麼、清了多少。
import pool from '@/lib/db';
import { migrateOnce } from './migrate-once.js';
import { recordJobRun } from './hr-job-runs-store.js';
import {
  RETENTION_POLICY, RETENTION_BATCH_LIMIT, RETENTION_TOTAL_LIMIT,
  retentionDue, retentionMode, retentionCountSql, retentionDeleteSql,
} from './hr-retention.js';

export const RETENTION_JOB_NAME = 'data-retention';
const FIRST_SCAN_KEY = 'retention_first_scan_at';
const LAST_COMPLETED_KEY = 'retention_last_completed_at';

// 清理查詢會掃時間欄；沒有索引的表補上（月度執行、成本低）。
export function ensureRetentionSchema(db = pool) {
  return migrateOnce('data-retention', async () => {
    for (const sql of [
      'CREATE INDEX IF NOT EXISTS hr_inbox_created ON hr_inbox_notifications(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_case_activity_created ON hr_case_activity(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_chat_messages_created ON hr_chat_messages(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_agency_audit_log_created ON hr_agency_audit_log(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_tc_audit_log_created ON hr_tc_audit_log(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_worker_activity_log_created ON hr_worker_activity_log(created_at)',
      'CREATE INDEX IF NOT EXISTS hr_employer_activity_log_created ON hr_employer_activity_log(created_at)',
    ]) {
      // 對應資料表還沒建（新環境）時跳過該索引，不擋啟動。
      try { await db.query(sql); } catch { /* 表還沒建 */ }
    }
  });
}

async function metaValue(db, key) {
  try {
    const { rows } = await db.query('SELECT value FROM hr_system_meta WHERE key=$1', [key]);
    return rows?.[0]?.value || null;
  } catch { return null; }
}

async function setMeta(db, key, value, detail = '') {
  await db.query(`INSERT INTO hr_system_meta(key,value,detail,updated_at) VALUES($1,$2,$3,NOW())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,detail=EXCLUDED.detail,updated_at=NOW()`,
  [key, value, detail]).catch(() => {});
}

/**
 * 跑一輪保留清理。deps（測試注入）：db、now、env、force（略過月度閘門）。
 * 回傳扁平數字物件（recordJobRun 摘要用）：processed=本輪處理總數，
 * 各政策鍵=該表符合（計數模式）或已刪（刪除模式）筆數，dryRun=1 表示只計數。
 */
export async function runDataRetention(deps = {}) {
  const db = deps.db || pool;
  const now = deps.now || new Date();
  const env = deps.env || process.env;
  if (env.HR_DATA_RETENTION === 'off') return { skipped: 'off', processed: 0 };
  await ensureRetentionSchema(db).catch(() => {});
  const [firstScanAt, lastCompletedAt] = await Promise.all([
    metaValue(db, FIRST_SCAN_KEY), metaValue(db, LAST_COMPLETED_KEY),
  ]);
  if (!deps.force && !retentionDue(lastCompletedAt, now)) {
    return { skipped: 'monthly_gate', processed: 0 };
  }
  const mode = retentionMode({ firstScanAt, now, forceDryRun: env.HR_RETENTION_DRY_RUN === '1' });
  const result = { processed: 0, dryRun: mode === 'count' ? 1 : 0 };
  let remaining = RETENTION_TOTAL_LIMIT;
  for (const policy of RETENTION_POLICY) {
    if (remaining <= 0) { result[policy.key] = 0; continue; }
    try {
      const exists = (await db.query('SELECT to_regclass($1) AS t', [`public.${policy.table}`])).rows?.[0]?.t;
      if (!exists) { result[policy.key] = 0; continue; }
      if (mode === 'count') {
        const { rows } = await db.query(retentionCountSql(policy), [policy.days]);
        result[policy.key] = Number(rows?.[0]?.n || 0);
      } else {
        const limit = Math.min(RETENTION_BATCH_LIMIT, remaining);
        const deleted = await db.query(retentionDeleteSql(policy), [policy.days, limit]);
        result[policy.key] = deleted.rowCount || 0;
        remaining -= result[policy.key];
      }
      result.processed += result[policy.key];
    } catch (error) {
      // 單表失敗（例如守衛引用的表還沒建）不擋其他表，記在結果裡。
      result[policy.key] = 0;
      result[`${policy.key}_failed`] = 1;
      console.error('hr_retention_table_failed', policy.key, error?.code || error?.name || 'Error');
    }
  }
  const stamp = now.toISOString();
  if (!firstScanAt) await setMeta(db, FIRST_SCAN_KEY, stamp, 'first scan: count only');
  await setMeta(db, LAST_COMPLETED_KEY, stamp, mode);
  return result;
}

// 系統狀態頁用：政策清單＋首次掃描／上次完成時間。
export async function retentionSummary(db = pool) {
  const [firstScanAt, lastCompletedAt] = await Promise.all([
    metaValue(db, FIRST_SCAN_KEY), metaValue(db, LAST_COMPLETED_KEY),
  ]);
  return {
    policies: RETENTION_POLICY.map(({ key, table, days }) => ({ key, table, days })),
    firstScanAt,
    lastCompletedAt,
    mode: retentionMode({ firstScanAt }),
  };
}

// 啟動後每日檢查一次（月度閘門在 runDataRetention 內）；
// HR_DATA_RETENTION=off 可停用。錯誤只記錄，不影響網站。
export function startDataRetentionJob({ intervalMs = 24 * 60 * 60 * 1000, firstDelayMs = 10 * 60 * 1000 } = {}) {
  if (globalThis.__hrDataRetentionJob) return;
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try { await recordJobRun(RETENTION_JOB_NAME, () => runDataRetention()); }
    catch (error) { console.error('hr_data_retention_job_failed', error?.code || error?.message || 'error'); }
    finally { running = false; }
  };
  globalThis.__hrDataRetentionJob = { first: setTimeout(runOnce, firstDelayMs), repeat: setInterval(runOnce, intervalMs) };
  globalThis.__hrDataRetentionJob.first.unref?.();
  globalThis.__hrDataRetentionJob.repeat.unref?.();
}

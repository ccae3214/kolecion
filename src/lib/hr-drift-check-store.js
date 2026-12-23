// 投影漂移每日檢查（盲點 15）：一致性漂移原本只有人開系統狀態頁時
// 才即時計數、啟動 log 記一行，漂移發生沒人知道。現在每日自動跑一次
// 全部漂移檢查（只計數、不改資料），結果記進 hr_job_runs，
// 系統狀態頁顯示最近一次每日檢查的時間與總漂移數；總數 > 0 另外
// console.error 告警（hr_drift_check_alert），方便 log 監控抓。
// HR_DRIFT_CHECK=off 可停用。
import pool from '@/lib/db';
import { recordJobRun } from './hr-job-runs-store.js';
import { DRIFT_CHECKS } from './hr-system-status-store.js';

export const DRIFT_CHECK_JOB_NAME = 'drift-check';

/**
 * 跑一輪漂移檢查。回傳扁平數字物件（recordJobRun 摘要用）：
 * processed／totalDrift=漂移總數，各檢查鍵=該項筆數，
 * checksFailed=跑不起來的檢查數（表還沒建等）。
 * 全部檢查都跑不起來才 throw（job 記 failed），單項失敗不擋其他項。
 */
export async function runDriftCheck({ db = pool } = {}) {
  const result = { processed: 0, totalDrift: 0, checksFailed: 0 };
  for (const [key, sql] of DRIFT_CHECKS) {
    try {
      const { rows } = await db.query(sql);
      result[key] = Number(rows?.[0]?.n || 0);
      result.totalDrift += result[key];
    } catch (error) {
      result[key] = 0;
      result.checksFailed += 1;
      console.error('hr_drift_check_item_failed', key, error?.code || error?.name || 'Error');
    }
  }
  result.processed = result.totalDrift;
  if (result.checksFailed === DRIFT_CHECKS.length) {
    throw new Error('drift_check_all_failed');
  }
  if (result.totalDrift > 0) {
    const nonzero = DRIFT_CHECKS.map(([key]) => key).filter(key => result[key] > 0)
      .map(key => `${key}=${result[key]}`).join(' ');
    console.error('hr_drift_check_alert', `total=${result.totalDrift}`, nonzero);
  }
  return result;
}

// 啟動後先跑一次（預設 5 分鐘後，避開啟動遷移尖峰），之後每 24 小時一次。
export function startDriftCheckJob({ intervalMs = 24 * 60 * 60 * 1000, firstDelayMs = 5 * 60 * 1000 } = {}) {
  if (globalThis.__hrDriftCheckJob) return;
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try { await recordJobRun(DRIFT_CHECK_JOB_NAME, () => runDriftCheck()); }
    catch (error) { console.error('hr_drift_check_job_failed', error?.code || error?.message || 'error'); }
    finally { running = false; }
  };
  globalThis.__hrDriftCheckJob = { first: setTimeout(runOnce, firstDelayMs), repeat: setInterval(runOnce, intervalMs) };
  globalThis.__hrDriftCheckJob.first.unref?.();
  globalThis.__hrDriftCheckJob.repeat.unref?.();
}

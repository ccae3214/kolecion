// 備份心跳告警 job（盲點 12-1）：每 6 小時檢查 hr_system_meta 的備份成功時間，
// 超過門檻（預設 36 小時，每日 17:00 備份漏跑一天就會觸發）就通知系統管理員
// （站內收件匣＋網頁推播＋email 備援，走 notifyEvent 的 backup_stale）。
// 同一輪過期 24 小時內只告警一次（meta 記上次告警＋notifyEvent 冷卻雙保險）。
// HR_BACKUP_HEARTBEAT=off 可停用；HR_BACKUP_HEARTBEAT_MAX_AGE_HOURS 調門檻；
// HR_BACKUP_R2_EXPECTED=1／HR_BACKUP_SQLITE_EXPECTED=1 表示即使從未成功也要告警。
import pool from '@/lib/db';
import { recordJobRun } from './hr-job-runs-store.js';
import { notifyEvent } from './hr-member-notices.js';
import { logError } from './hr-error.js';
import {
  BACKUP_HEARTBEAT_KEYS, evaluateBackupHeartbeat, backupHeartbeatDetail,
} from './hr-backup-heartbeat.js';

export const BACKUP_HEARTBEAT_JOB_NAME = 'backup-heartbeat';
const LAST_ALERT_KEY = 'backup_heartbeat_last_alert_at';
const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

async function metaValues(db, keys) {
  try {
    const { rows } = await db.query('SELECT key,value FROM hr_system_meta WHERE key = ANY($1::text[])', [keys]);
    return Object.fromEntries((rows || []).map(row => [row.key, row.value]));
  } catch (error) {
    // meta 表還沒建（42P01）視為無紀錄；其他查詢失敗必須現形，
    // 不能吞成「從未備份」又因未設 EXPECTED 旗標而不告警。
    if (error?.code === '42P01') return {};
    logError('hr_backup_heartbeat_meta_query_failed', error);
    throw error;
  }
}

async function setMeta(db, key, value, detail = '') {
  await db.query(`INSERT INTO hr_system_meta(key,value,detail,updated_at) VALUES($1,$2,$3,NOW())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,detail=EXCLUDED.detail,updated_at=NOW()`,
  [key, value, detail]).catch(() => {});
}

/**
 * 跑一輪心跳檢查。deps（測試注入）：db、now、env、notify。
 * 回傳扁平數字物件（recordJobRun 摘要用）。
 */
export async function runBackupHeartbeat(deps = {}) {
  const db = deps.db || pool;
  const now = deps.now || new Date();
  const env = deps.env || process.env;
  if (env.HR_BACKUP_HEARTBEAT === 'off') return { skipped: 'off', processed: 0, stale: 0, alerted: 0 };
  const meta = await metaValues(db, [...Object.values(BACKUP_HEARTBEAT_KEYS), LAST_ALERT_KEY]);
  const { stale, maxAgeHours } = evaluateBackupHeartbeat({
    lastBackupAt: meta[BACKUP_HEARTBEAT_KEYS.backup] || null,
    lastR2At: meta[BACKUP_HEARTBEAT_KEYS.r2] || null,
    lastSqliteAt: meta[BACKUP_HEARTBEAT_KEYS.sqlite] || null,
    r2Expected: env.HR_BACKUP_R2_EXPECTED === '1',
    sqliteExpected: env.HR_BACKUP_SQLITE_EXPECTED === '1',
    now,
    maxAgeHours: env.HR_BACKUP_HEARTBEAT_MAX_AGE_HOURS,
  });
  const result = { processed: 1, stale: stale.length, alerted: 0, maxAgeHours };
  if (!stale.length) return result;
  const detail = backupHeartbeatDetail(stale);
  console.error('hr_backup_heartbeat_stale', detail);
  const lastAlertAt = Date.parse(meta[LAST_ALERT_KEY] || '');
  if (Number.isFinite(lastAlertAt) && now.getTime() - lastAlertAt < ALERT_COOLDOWN_MS) {
    result.cooldown = 1;
    return result;
  }
  const notify = deps.notify || notifyEvent;
  const sent = await notify('backup_stale', {
    ref: 'backup-heartbeat',
    detail: { summary: detail, maxAgeHours },
    url: '/hr',
  }, deps.notifyDeps || {});
  result.alerted = sent > 0 ? 1 : 0;
  result.sent = sent;
  // 有送達才記告警時間；沒管理員可通知時不記，下一輪繼續嘗試（log 已現形）。
  if (sent > 0) await setMeta(db, LAST_ALERT_KEY, now.toISOString(), detail);
  return result;
}

// 啟動 15 分鐘後先查一次，之後每 6 小時；錯誤只記錄，不影響網站。
export function startBackupHeartbeatJob({ intervalMs = 6 * 60 * 60 * 1000, firstDelayMs = 15 * 60 * 1000 } = {}) {
  if (globalThis.__hrBackupHeartbeatJob) return;
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try { await recordJobRun(BACKUP_HEARTBEAT_JOB_NAME, () => runBackupHeartbeat()); }
    catch (error) { console.error('hr_backup_heartbeat_job_failed', error?.code || error?.message || 'error'); }
    finally { running = false; }
  };
  globalThis.__hrBackupHeartbeatJob = { first: setTimeout(runOnce, firstDelayMs), repeat: setInterval(runOnce, intervalMs) };
  globalThis.__hrBackupHeartbeatJob.first.unref?.();
  globalThis.__hrBackupHeartbeatJob.repeat.unref?.();
}

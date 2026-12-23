// 通知 outbox 重試的背景執行者（第四輪第 3 項止血）：
// 以前只有申請當下的一次 dispatch 與手動 worker script，正式環境沒有常駐執行者，
// 第一次寄送失敗（retry）之後就永遠沒人再送。現在掛進 app 既有 job 排程
//（instrumentation 啟動），每分鐘掃一次到期的 pending／retry。
// dispatch 本身有 lease＋SKIP LOCKED，多個行程同時跑也不會重複寄。
//
// 積壓指標（優化第一批 PR3）：每次 dispatch 後量測剩餘待送（pending＋retry，
// processing 是寄送中不算積壓）的數量與最老一筆的 age（秒），分 web／email
// 通道。數字攤平回傳，recordJobRun 會存進 hr_job_runs.detail；最老 age 超過門檻 log warn＋通知管理員（notifyEvent 冷卻 6 小時）。
// 門檻 HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS，未設／無效用預設
// 900 秒：正常重試生命週期（退避 5+10+20+40+80 秒＋每分鐘一輪）遠低於此，
// 超過代表卡住（設定缺失、通道未設定、provider 長期失敗等）。
import pool from '@/lib/db';
import { dispatchNotifications, ensureNotificationSchema } from '@/lib/hr-notifications';
import { recordJobRun } from '@/lib/hr-job-runs-store';
import { notifyEvent } from '@/lib/hr-member-notices';

export const DEFAULT_BACKLOG_WARN_AGE_SECONDS = 900;

export function backlogWarnAgeSeconds(env = process.env) {
  const value = Number(env.HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_BACKLOG_WARN_AGE_SECONDS;
}

// 一次 aggregate 分通道計數＋最老 age；WHERE 條件與部分索引
// hr_notification_outbox_backlog（channel, created_at）WHERE status IN
// ('pending','retry') 對齊，只掃待送列，不掃全表。無積壓時 age 為 0。
export async function getNotificationOutboxBacklog(db = pool) {
  const { rows } = await db.query(`SELECT channel, count(*)::int AS waiting,
      GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - MIN(created_at)))))::int AS oldest_age_seconds
    FROM hr_notification_outbox
    WHERE status IN ('pending','retry')
    GROUP BY channel`);
  const byChannel = { web: { waiting: 0, oldestAgeSeconds: 0 }, email: { waiting: 0, oldestAgeSeconds: 0 } };
  let waiting = 0;
  let oldestAgeSeconds = 0;
  for (const row of rows || []) {
    const entry = {
      waiting: Number(row.waiting) || 0,
      oldestAgeSeconds: Math.max(0, Number(row.oldest_age_seconds) || 0),
    };
    byChannel[row.channel] = entry;
    waiting += entry.waiting;
    oldestAgeSeconds = Math.max(oldestAgeSeconds, entry.oldestAgeSeconds);
  }
  return { waiting, oldestAgeSeconds, byChannel };
}

export async function runNotificationOutboxOnce({
  db = pool, dispatch = dispatchNotifications, ensure = ensureNotificationSchema,
  env = process.env, logger = console, notify = notifyEvent,
} = {}) {
  await ensure(db);
  const counts = await dispatch(db, { limit: 20 });
  const result = counts.configurationMissing ? { ...counts, skipped: 'configuration_missing' } : { ...counts };
  // 設定缺失時更要量測：通知會一直卡在 pending，age 增長就是告警訊號。
  // 量測失敗不擋 job 本身（與 recordJobRun 同原則），只留 log。
  try {
    const backlog = await getNotificationOutboxBacklog(db);
    const warnAgeSeconds = backlogWarnAgeSeconds(env);
    const backlogWarn = backlog.oldestAgeSeconds > warnAgeSeconds;
    Object.assign(result, {
      backlogWaiting: backlog.waiting,
      backlogOldestAgeSeconds: backlog.oldestAgeSeconds,
      backlogWebWaiting: backlog.byChannel.web.waiting,
      backlogWebOldestAgeSeconds: backlog.byChannel.web.oldestAgeSeconds,
      backlogEmailWaiting: backlog.byChannel.email.waiting,
      backlogEmailOldestAgeSeconds: backlog.byChannel.email.oldestAgeSeconds,
      backlogWarn,
    });
    if (backlogWarn) {
      logger.warn('hr_notification_outbox_backlog_warn', JSON.stringify({
        backlogWaiting: backlog.waiting,
        backlogOldestAgeSeconds: backlog.oldestAgeSeconds,
        warnAgeSeconds,
        byChannel: backlog.byChannel,
      }));
      // 門檻告警（第一性原則：卡住要有人知道，不是狀態頁多一張卡）。
      // notifyEvent 冷卻 6 小時，站內收件匣即時可見，不靠卡住的通道本身。
      result.backlogAlerted = await notify('outbox_backlog', {
        ref: 'notification-outbox',
        detail: { waiting: backlog.waiting, oldestAgeSeconds: backlog.oldestAgeSeconds, warnAgeSeconds },
        url: '/hr',
      }, { db }).catch(() => 0);
    }
  } catch (error) {
    logger.error('hr_notification_outbox_backlog_check_failed', error?.code || error?.message || 'error');
  }
  return result;
}

export function startNotificationOutboxJob({ intervalMs = 60 * 1000, firstDelayMs = 45 * 1000 } = {}) {
  if (globalThis.__hrNotificationOutboxJob) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await recordJobRun('notification-outbox', () => runNotificationOutboxOnce());
    } catch (error) {
      console.error('hr_notification_outbox_job_failed', error?.code || error?.message || 'error');
    } finally { running = false; }
  };
  globalThis.__hrNotificationOutboxJob = { first: setTimeout(run, firstDelayMs), repeat: setInterval(run, intervalMs) };
  globalThis.__hrNotificationOutboxJob.first.unref?.();
  globalThis.__hrNotificationOutboxJob.repeat.unref?.();
}

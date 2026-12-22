// 通知 outbox 重試的背景執行者（第四輪第 3 項止血）：
// 以前只有申請當下的一次 dispatch 與手動 worker script，正式環境沒有常駐執行者，
// 第一次寄送失敗（retry）之後就永遠沒人再送。現在掛進 app 既有 job 排程
//（instrumentation 啟動），每分鐘掃一次到期的 pending／retry。
// dispatch 本身有 lease＋SKIP LOCKED，多個行程同時跑也不會重複寄。
import pool from '@/lib/db';
import { dispatchNotifications, ensureNotificationSchema } from '@/lib/hr-notifications';
import { recordJobRun } from '@/lib/hr-job-runs-store';

export async function runNotificationOutboxOnce({ db = pool, dispatch = dispatchNotifications, ensure = ensureNotificationSchema } = {}) {
  await ensure(db);
  const counts = await dispatch(db, { limit: 20 });
  if (counts.configurationMissing) return { ...counts, skipped: 'configuration_missing' };
  return counts;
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

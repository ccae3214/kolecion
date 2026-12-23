// 伺服器啟動時（僅 Node 環境）：先跑資料表遷移，再啟動「體檢／核准函到期提醒」的背景推播。
// 設定 HR_STARTUP_MIGRATIONS=off 可略過啟動遷移（改回第一個請求時才補跑）；HR_EXPIRY_REMINDERS=off 可關閉背景推播（畫面上的提醒不受影響）。
// 行程提醒（今天要體檢／上課／考試）：HR_SCHEDULE_REMINDERS=off 可關閉；預設只寄 email 給沒綁 LINE 的會員。
// 個人文件 OCR 預檢：上傳後在本機排隊 OCR 並存下提示；HR_DOCUMENT_PRECHECK=off 可關閉（上傳不受影響）。
import { runStartupMigrations } from '@/lib/hr-migrations';
import { markMigrationsSkipped } from '@/lib/hr-readiness';
import { startExpiryReminderJob } from '@/lib/hr-expiry-reminders-store';
import { registerCallNotifyHook } from '@/lib/hr-call-notify-store';
import { registerMissedCallHook } from '@/lib/hr-missed-call';
import { startScheduleReminderJob } from '@/lib/hr-schedule-reminders-store';
import { startNotificationOutboxJob } from '@/lib/hr-outbox-job-store';

import { startTrainingStatusJob } from '@/lib/hr-training-auto-sync';
import { documentPrecheckEnabled, startDocumentCheckJob } from '@/lib/hr-document-precheck-store';
import { startDataRetentionJob } from '@/lib/hr-retention-store';
import { startBackupHeartbeatJob } from '@/lib/hr-backup-heartbeat-store';
import { startDriftCheckJob } from '@/lib/hr-drift-check-store';

export async function registerNode() {
  // 先登記：這一步不需要資料庫，不能被下面的遷移拖慢或擋住（資料庫剛好連不上時遷移會丟出錯誤）。
  registerCallNotifyHook(); // 有人撥號時通知不在線上的被叫者（網頁推播）
  registerMissedCallHook(); // 未接來電寫進聊天室系統訊息＋推播（第四輪第 15 項）
  // 公告改用 Reply（推播額度已滿）：會員傳訊息到官方帳號時自動回覆，見 webhook route。
  if (process.env.HR_STARTUP_MIGRATIONS === 'off') markMigrationsSkipped();
  const migrationsReady = process.env.HR_STARTUP_MIGRATIONS !== 'off' && await runStartupMigrations();
  if (process.env.HR_EXPIRY_REMINDERS !== 'off') startExpiryReminderJob();
  if (migrationsReady && process.env.HR_TRAINING_STATUS_JOB !== 'off') startTrainingStatusJob();
  if (process.env.HR_SCHEDULE_REMINDERS !== 'off') startScheduleReminderJob();
  if (documentPrecheckEnabled()) startDocumentCheckJob();
  // 通知 outbox 重試執行者（第四輪第 3 項）：HR_NOTIFICATION_OUTBOX_JOB=off 可關閉。
  if (process.env.HR_NOTIFICATION_OUTBOX_JOB !== 'off') startNotificationOutboxJob();
  // 資料保留清理（第 16 項）：每日檢查、每月執行，第一次只計數；HR_DATA_RETENTION=off 可停用。
  if (process.env.HR_DATA_RETENTION !== 'off') startDataRetentionJob();
  // 備份心跳告警（盲點 12-1）：備份/R2/SQLite 無成功紀錄逾門檻就通知管理員；HR_BACKUP_HEARTBEAT=off 可停用。
  if (process.env.HR_BACKUP_HEARTBEAT !== 'off') startBackupHeartbeatJob();
  // 投影漂移每日檢查（盲點 15）：只計數不改資料，結果進系統狀態頁；HR_DRIFT_CHECK=off 可停用。
  if (process.env.HR_DRIFT_CHECK !== 'off') startDriftCheckJob();
}

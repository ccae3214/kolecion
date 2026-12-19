// 伺服器啟動時（僅 Node 環境）：先跑資料表遷移，再啟動「體檢／核准函到期提醒」的背景推播。
// 設定 HR_STARTUP_MIGRATIONS=off 可略過啟動遷移（改回第一個請求時才補跑）；HR_EXPIRY_REMINDERS=off 可關閉背景推播（畫面上的提醒不受影響）。
// 行程提醒（今天要體檢／上課／考試）：HR_SCHEDULE_REMINDERS=off 可關閉；預設只寄 email 給沒綁 LINE 的會員。
// 個人文件 OCR 預檢：上傳後在本機排隊 OCR 並存下提示；HR_DOCUMENT_PRECHECK=off 可關閉（上傳不受影響）。
import { runStartupMigrations } from '@/lib/hr-migrations';
import { startExpiryReminderJob } from '@/lib/hr-expiry-reminders-store';
import { registerCallNotifyHook } from '@/lib/hr-call-notify-store';
import { startScheduleReminderJob } from '@/lib/hr-schedule-reminders-store';
import { startLineRichMenuCleanup } from '@/lib/hr-line-rich-menu-cleanup';
import { startLineAnnouncement } from '@/lib/hr-line-announcement';

import { startTrainingStatusJob } from '@/lib/hr-training-auto-sync';
import { documentPrecheckEnabled, startDocumentCheckJob } from '@/lib/hr-document-precheck-store';

export async function registerNode() {
  // 先登記：這一步不需要資料庫，不能被下面的遷移拖慢或擋住（資料庫剛好連不上時遷移會丟出錯誤）。
  registerCallNotifyHook(); // 有人撥號時通知不在線上的被叫者（網頁推播）
  startLineRichMenuCleanup(); // LINE Bot 已停用：刪掉所有 rich menu，解除會員各自綁定的選單
  startLineAnnouncement(); // 一次性 LINE 廣播：告訴所有會員通知已改到 APP（只送一次）
  const migrationsReady = process.env.HR_STARTUP_MIGRATIONS !== 'off' && await runStartupMigrations();
  if (process.env.HR_EXPIRY_REMINDERS !== 'off') startExpiryReminderJob();
  if (migrationsReady && process.env.HR_TRAINING_STATUS_JOB !== 'off') startTrainingStatusJob();
  if (process.env.HR_SCHEDULE_REMINDERS !== 'off') startScheduleReminderJob();
  if (documentPrecheckEnabled()) startDocumentCheckJob();
}

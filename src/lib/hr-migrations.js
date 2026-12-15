// 伺服器啟動時，把所有資料表遷移（CREATE／ALTER、舊資料補欄位）一次跑完。
// - 用 PostgreSQL advisory lock 排隊：多個行程／副本同時啟動時，同一時間只有一個在改資料表，不會搶 DDL 鎖。
// - 跑完後各個 ensure* 都已完成（migrateOnce 記錄在 globalThis），請求路徑只是等一個已完成的 Promise，不再改資料表。
// - 資料庫暫時連不上時會重試幾次；仍失敗只記錄錯誤、不讓伺服器掛掉，這時第一個請求會照舊補跑（行為與修改前相同）。
import pool from '@/lib/db';
import { runMigrationSteps } from '@/lib/migration-runner';
import { ensureHrIdentitySchema } from '@/lib/hr-access';
import { ensureSchema, ensureChatSchema, ensureLineSchema, ensureWorkerProgressSchema } from '@/lib/hr-schema';
import { ensureCertificationSchema } from '@/lib/hr-agency-certification-store';
import { ensureProgressSchema } from '@/lib/hr-agency-auth-progress-store';
import { ensureAgencyProfileSchema } from '@/lib/hr-agency-profile';
import { ensureAgencyRecordsSchema } from '@/lib/hr-agency-records';
import { ensureBillingSchema } from '@/lib/hr-billing-store';
import { ensureCaseFeeSchema } from '@/lib/hr-case-fees-store';
import { ensureInboxSchema } from '@/lib/hr-inbox-store';
import { ensureStudentConsentSchema } from '@/lib/hr-student-consent-store';
import { ensurePlacementSchema } from '@/lib/hr-placement-store';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { ensureFollowupSchema } from '@/lib/hr-welfare-followups';
import { ensureEmployerDocumentsSchema } from '@/lib/hr-employer-documents';
import { ensureNotificationSchema } from '@/lib/hr-notifications';
import { ensureAuditSchema } from '@/lib/hr-audit';
import { ensureAgencyAuditSchema } from '@/lib/hr-agency-audit';
import { ensureTrainingCenterAuditSchema } from '@/lib/hr-tc-audit';
import { ensureWorkerLogSchema } from '@/lib/hr-worker-log';
import { ensureEmployerLogSchema } from '@/lib/hr-employer-log';
import { ensureLineLanguageSyncSchema } from '@/lib/hr-line-language-sync';
import { ensureLogTable as ensureExpiryReminderLog } from '@/lib/hr-expiry-reminders-store';
import { ensureScheduleLogTable } from '@/lib/hr-schedule-reminders-store';
import { ensurePushSchema } from '@/lib/hr-call-notify-store';
import { ensureLineHandoffSchema } from '@/lib/hr-line-handoff-store';
import { ensureSchemaNormalization } from '@/lib/hr-schema-normalize';
import { ensureWorkerPhotoSchema, migrateLegacyWorkerPhotos } from '@/lib/hr-worker-photo';
import { ensureTrainingCenterEntitySchema } from '@/lib/hr-training-center-entity';
import { ensureWorkerStatusSyncSchema } from '@/lib/hr-worker-status-sync';
import { ensureDocumentCheckSchema } from '@/lib/hr-document-precheck-store';

// 順序有相依：核心資料表 → 身分／會員 → 其餘功能。
export const MIGRATION_STEPS = [
  ['core', () => ensureSchema()],
  ['identity', () => ensureHrIdentitySchema()],
  // 履歷照片：建立加密表，再把 JSONB 裡的舊照片逐筆搬過去（已搬過的不會重複處理）。
  ['worker-photos', async () => {
    await ensureWorkerPhotoSchema(pool);
    const result = await migrateLegacyWorkerPhotos(pool);
    if (result.moved || result.skipped) console.info('hr_worker_photo_migration', JSON.stringify(result));
  }],
  ['agency-certification', () => ensureCertificationSchema(pool)],
  ['agency-cert-progress', () => ensureProgressSchema(pool)],
  ['agency-profile', () => ensureAgencyProfileSchema(pool)],
  ['agency-records', () => ensureAgencyRecordsSchema(pool)],
  // 費用與請款：請款單與收款（見 hr-billing-store.js）。
  ['billing', () => ensureBillingSchema(pool)],
  // 案件費用（僅系統管理員，見 hr-case-fees-store.js）。
  ['case-fees', () => ensureCaseFeeSchema(pool)],
  // 站內通知收件匣（見 hr-inbox-store.js）。
  ['inbox', () => ensureInboxSchema(pool)],
  // 學員報名及同意書：工人線上簽署（見 hr-student-consent-store.js）。
  ['student-consent', () => ensureStudentConsentSchema(pool)],
  // 在台工作者管理：聘僱許可期限、續聘進度與在台聘僱結束紀錄（見 hr-placement-store.js）。
  ['placements', () => ensurePlacementSchema(pool)],
  ['training-center', () => ensureTrainingCenterSchema()],
  // 訓練中心獨立資料表：hr_tc_* 改指向 hr_training_centers，刪除中心帳號不再連帶刪掉中心資料（見 hr-training-center-entity.js）。
  ['training-center-entity', () => ensureTrainingCenterEntitySchema(pool)],
  ['employer-documents', () => ensureEmployerDocumentsSchema()],
  ['welfare-followups', () => ensureFollowupSchema(pool)],
  ['notifications', () => ensureNotificationSchema(pool)],
  ['audit', () => ensureAuditSchema()],
  ['agency-audit', () => ensureAgencyAuditSchema()],
  ['training-center-audit', () => ensureTrainingCenterAuditSchema()],
  ['worker-log', () => ensureWorkerLogSchema()],
  ['employer-log', () => ensureEmployerLogSchema()],
  ['worker-progress', () => ensureWorkerProgressSchema()],
  // 個人文件 OCR 預檢結果（只存提示，不存 OCR 全文；見 hr-document-precheck-store.js）。
  ['document-checks', () => ensureDocumentCheckSchema(pool)],
  ['chat', () => ensureChatSchema()],
  ['line-bot', () => ensureLineSchema()],
  ['line-language-sync', () => ensureLineLanguageSyncSchema()],
  ['expiry-reminder-log', () => ensureExpiryReminderLog()],
  ['schedule-reminder-log', () => ensureScheduleLogTable()],
  ['push-subscriptions', () => ensurePushSchema()],
  ['line-handoff', () => ensureLineHandoffSchema()],
  // 體檢／訓練狀態與申請程序：以工作者層級為準，trigger 同步到尚未結案的案件（見 hr-worker-status-sync.js）。
  ['worker-status-sync', () => ensureWorkerStatusSyncSchema(pool)],
  // 放最後：所有資料表都建好之後，才封存舊表、補索引與約束（見 hr-schema-normalize.js）。
  ['schema-normalize', () => ensureSchemaNormalization(pool)],
];

export function runStartupMigrations(options = {}) {
  return runMigrationSteps({ db: pool, steps: MIGRATION_STEPS, ...options });
}

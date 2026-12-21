import pool from '@/lib/db';
import { runMigrationSteps } from '@/lib/migration-runner';
import { ensureHrIdentitySchema } from '@/lib/hr-access';
import { ensureSchema, ensureChatSchema, ensureLineSchema, ensureWorkerProgressSchema } from '@/lib/hr-schema';
import { ensureCertificationSchema } from '@/lib/hr-agency-certification-store';
import { ensureProgressSchema } from '@/lib/hr-agency-auth-progress-store';
import { ensureAgencyProfileSchema } from '@/lib/hr-agency-profile';
import { ensureAgencyRecordsSchema } from '@/lib/hr-agency-records';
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
import { refreshDefaultCourseContent } from '@/lib/hr-tc-course-refresh-store';

// 啟動時補齊資料表/欄位。
export const MIGRATION_STEPS = [
  ['core', () => ensureSchema()],
  ['identity', () => ensureHrIdentitySchema()],
  ['worker-photos', async () => {
    await ensureWorkerPhotoSchema(pool);
    const result = await migrateLegacyWorkerPhotos(pool);
    if (result.moved || result.skipped) console.info('hr_worker_photo_migration', JSON.stringify(result));
  }],
  ['agency-certification', () => ensureCertificationSchema(pool)],
  ['agency-cert-progress', () => ensureProgressSchema(pool)],
  ['agency-profile', () => ensureAgencyProfileSchema(pool)],
  ['agency-records', () => ensureAgencyRecordsSchema(pool)],
  // 案件費用（僅系統管理員；hr-case-fees-store.js）。
  ['case-fees', () => ensureCaseFeeSchema(pool)],
  ['inbox', () => ensureInboxSchema(pool)],
  ['student-consent', () => ensureStudentConsentSchema(pool)],
  ['placements', () => ensurePlacementSchema(pool)],
  ['training-center', () => ensureTrainingCenterSchema()],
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
  ['document-checks', () => ensureDocumentCheckSchema(pool)],
  ['chat', () => ensureChatSchema()],
  ['line-bot', () => ensureLineSchema()],
  ['line-language-sync', () => ensureLineLanguageSyncSchema()],
  ['expiry-reminder-log', () => ensureExpiryReminderLog()],
  ['schedule-reminder-log', () => ensureScheduleLogTable()],
  ['push-subscriptions', () => ensurePushSchema()],
  ['line-handoff', () => ensureLineHandoffSchema()],
  ['worker-status-sync', () => ensureWorkerStatusSyncSchema(pool)],
  // 台灣仲介事項暫時隱藏：停在「抵台安排」階段的案件直接改為完成（不發通知，資料保留）。
  ['hide-taiwan-agency-steps', async () => {
    await pool.query("UPDATE hr_cases SET stage='completed',updated_at=NOW() WHERE stage='arrangement'");
  }],
  // 中文 A1 例句/對話生活化：已匯入的預設課程單元，內容仍是舊版才更新（手動編輯過的不覆蓋）。
  ['tc-course-content-refresh', async () => {
    const updated = await refreshDefaultCourseContent(pool);
    if (updated) console.info('tc_course_content_refresh', updated);
  }],
  // 已取消需求單的殘留案件：管理者取消需求單時連動結案上線前，案件還掛進行中，啟動時補結案（保留資料）。
  ['close-cases-of-cancelled-orders', async () => {
    await pool.query(`UPDATE hr_cases c SET status='closed',updated_at=NOW()
      WHERE c.status<>'closed' AND EXISTS (
        SELECT 1 FROM hr_job_order_candidates cand
        JOIN hr_job_order_routes r ON r.id=cand.route_id
        JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        JOIN hr_job_orders o ON o.id=oa.job_order_id
        WHERE cand.case_id=c.id AND o.status='cancelled')`);
  }],
  ['schema-normalize', () => ensureSchemaNormalization(pool)],
];

export function runStartupMigrations(options = {}) {
  return runMigrationSteps({ db: pool, steps: MIGRATION_STEPS, ...options });
}

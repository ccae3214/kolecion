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
import { ensureTcReminderLogTable } from '@/lib/hr-tc-reminders-store';
import { ensurePushSchema } from '@/lib/hr-call-notify-store';
import { ensureLineHandoffSchema } from '@/lib/hr-line-handoff-store';
import { ensurePasswordResetSchema } from '@/lib/hr-password-reset-store';
import { ensureSchemaNormalization } from '@/lib/hr-schema-normalize';
import { ensureWorkerPhotoSchema, migrateLegacyWorkerPhotos } from '@/lib/hr-worker-photo';
import { ensureTrainingCenterEntitySchema } from '@/lib/hr-training-center-entity';
import { ensureWorkerStatusSyncSchema } from '@/lib/hr-worker-status-sync';
import { ensureDocumentCheckSchema } from '@/lib/hr-document-precheck-store';
import { refreshDefaultCourseContent } from '@/lib/hr-tc-course-refresh-store';
import { runVersionedMigration } from '@/lib/hr-migration-watermark';
import { ensureRetentionSchema } from '@/lib/hr-retention-store';
import { ensureJobRunsSchema, recordJobOutcome } from '@/lib/hr-job-runs-store';
import { markMigrationsRunning, markMigrationsFinished } from '@/lib/hr-readiness';
import { runSchemaMigrations } from '@/lib/schema-migration-runner';
import { SCHEMA_MIGRATIONS } from '@/lib/schema-migrations/index';

// 一次性 data-fix 水位（第四輪第 3 項）：三支裸 UPDATE 以前每次開機重跑，
// reopen 會把管理員手動再結案的案件「復活」、備註越疊越長。現在跑完寫水位、只跑一次。
async function runDataFixOnce(key, run) {
  await runVersionedMigration(pool.query.bind(pool), { key, version: '1' }, run);
}

// 啟動時補齊資料表/欄位。
export const MIGRATION_STEPS = [
  ['core', client => ensureSchema(client)],
  ['job-runs', () => ensureJobRunsSchema(pool)],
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
  ['tc-reminder-log', () => ensureTcReminderLogTable()],
  ['push-subscriptions', () => ensurePushSchema()],
  ['line-handoff', () => ensureLineHandoffSchema()],
  ['password-reset', () => ensurePasswordResetSchema()],
  ['worker-status-sync', () => ensureWorkerStatusSyncSchema(pool)],
  // 案件階段新增「已錄用」（hired）：OEC/簽證辦好但工人還沒到台灣的階段，放寬 stage 檢查。
  ['case-stage-hired', async () => {
    await pool.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='hr_cases_stage_check') THEN
        ALTER TABLE hr_cases DROP CONSTRAINT hr_cases_stage_check;
      END IF;
      ALTER TABLE hr_cases ADD CONSTRAINT hr_cases_stage_check
        CHECK (stage IN ('intake','matching','documents','medical_training','application','hired','arrangement','completed'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  }],
  // 台灣仲介事項暫時隱藏：已入境、停在「抵台安排」階段的案件改為完成（不發通知，資料保留）。
  // 還沒入境的不能完成，維持已錄用（見下方 reopen 誤結案還原）。
  ['hide-taiwan-agency-steps', () => runDataFixOnce('data-fix:hide-taiwan-agency-steps', async () => {
    await pool.query(`UPDATE hr_cases c SET stage='completed',updated_at=NOW() WHERE c.stage='arrangement'
      AND (EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
        OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`);
  })],
  // 中文 A1 例句/對話生活化（一次性）：已匯入的預設課程單元，內容仍是舊版才更新（手動編輯過的不覆蓋）；
  // 跑完寫水位（hr_migration_watermarks），之後啟動只查水位、不再跑 UPDATE，見 hr-tc-course-refresh-store。
  ['tc-course-content-refresh', async () => {
    const updated = await refreshDefaultCourseContent(pool);
    if (updated) console.info('tc_course_content_refresh', updated);
  }],
  // 已取消需求單的殘留案件：只有確定工人已到台灣的才補結案（保留資料）；未入境的維持已錄用。
  ['close-cases-of-cancelled-orders', () => runDataFixOnce('data-fix:close-cases-of-cancelled-orders', async () => {
    await pool.query(`UPDATE hr_cases c SET status='closed',closed_at=COALESCE(c.closed_at,NOW()),updated_at=NOW()
      WHERE c.status<>'closed' AND EXISTS (
        SELECT 1 FROM hr_job_order_candidates cand
        JOIN hr_job_order_routes r ON r.id=cand.route_id
        JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        JOIN hr_job_orders o ON o.id=oa.job_order_id
        WHERE cand.case_id=c.id AND o.status='cancelled')
      AND (EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
        OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`);
  })],
  // 還原誤結案：先前自動結案（備註有「案件自動結案」）但工人其實還沒入境的案件，改回進行中（已錄用）。
  // 手動結案沒有該備註，不動。階段停在 completed 但未入境的改回已錄用，之後 refreshCaseStage 會再校正。
  ['reopen-auto-closed-not-arrived', () => runDataFixOnce('data-fix:reopen-auto-closed-not-arrived', async () => {
    // 已還原過（備註有還原字樣）又被手動結案的，不再打開：水位上線那一次也不能復活手動結案。
    await pool.query(`UPDATE hr_cases c SET status='open',closed_at=NULL,updated_at=NOW(),
        notes=notes||E'\n工人尚未入境，案件還原為已錄用（結案需確定已到台灣）。'
      WHERE c.status='closed' AND position('案件自動結案' IN c.notes)>0 AND position('工人尚未入境，案件還原為已錄用' IN c.notes)=0
      AND NOT (EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
        OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`);
    await pool.query(`UPDATE hr_cases c SET stage='hired',updated_at=NOW()
      WHERE c.stage='completed' AND c.status<>'closed'
      AND NOT (EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
        OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`);
  })],
  ['data-retention', () => ensureRetentionSchema(pool)],
  ['schema-normalize', () => ensureSchemaNormalization(pool)],
  // 版本化 DDL migration（盲點 18）：放最後，ensure 步驟把所有表建好後
  // 才跑編號 migration（src/lib/schema-migrations/）。首次啟動只建
  // public.schema_migrations 並標記 0001 baseline，不重跑舊 DDL；新編號
  // 依序、各自交易套用。失敗丟回外層標記／重試，其餘步驟已完成、
  // app 照常啟動。規矩見 docs/SCHEMA_MIGRATIONS.md。
  ['schema-migrations', async () => {
    const result = await runSchemaMigrations({ db: pool, migrations: SCHEMA_MIGRATIONS });
    if (result.applied.length) console.info('schema_migrations_applied', JSON.stringify(result.applied));
  }],
];

export async function runStartupMigrations(options = {}) {
  const started = Date.now();
  markMigrationsRunning();
  let ok = false;
  try {
    ok = await runMigrationSteps({
      db: pool, steps: MIGRATION_STEPS, ...options,
      onResult: result => markMigrationsFinished(result),
    });
  } catch (error) {
    markMigrationsFinished({ ok: false, failed: MIGRATION_STEPS.map(([name]) => name) });
    throw error;
  }
  // 系統狀態頁看得到最近一次啟動遷移結果（記錄失敗不影響啟動）。
  await recordJobOutcome('startup-migrations', {
    ok, durationMs: Date.now() - started, detail: JSON.stringify({ steps: MIGRATION_STEPS.length }),
    errorCode: ok ? '' : 'migration_failed',
  });
  return ok;
}

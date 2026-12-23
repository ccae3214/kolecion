// 工作者層級與案件層級的進度：以「工作者層級」為準，尚未結案的案件跟著同步。
//
// 同樣的資訊存了兩份：
// - 體檢／訓練狀態：hr_worker_health_training（工作者）↔ hr_cases.medical_status／training_status（案件）
// - 申請程序：hr_worker_progress_steps（工作者）↔ hr_application_steps（案件）
// 工作者層級在還沒建案時就能記錄，也是三個寫入入口（仲介工作者頁、案件頁、訓練自動同步）共同的依據，所以以它為準。
// 已結案的案件保留結案當時的值（當作歷史），不再跟著變動。
//
// 第四輪第 16 項收斂為單一事實來源（規則見 hr-step-source.js）：
// 工作者層是唯一事實，案件層是唯讀投影（已結案凍結為歷史）。
// 1. 補資料＋投影收斂（水位 steps-single-source，只跑一次）：案件有值但
//    工作者層沒有的補進工作者層（只新增、不覆寫）；進行中案件投影與工作者層
//    不一致的以工作者層為準修齊。水位之後不再重跑 backfill，
//    手動更正／刪除的步驟不會被啟動遷移復活。
// 2. 資料庫 trigger：工作者層有變動時，自動投影到尚未結案的案件
//    （缺投影列就補建），之後就不會再不一致。
// 3. 一致性檢查：仍不一致的只記錄在 log 與系統狀態頁漂移計數，不自動改。
import { migrateOnce } from './migrate-once.js';
import { WORKER_PROGRESS_STEPS } from './hr-worker-progress.js';
import { migrationWatermarkDone, markMigrationWatermark } from './hr-migration-watermark.js';

export const STEPS_SINGLE_SOURCE_WATERMARK = { key: 'steps-single-source', version: '2026-12-22-worker-source-v1' };

// 步驟來源標記與更正墓碑欄位（兩層都有；投影複製工作者層的標記）。
export const STEP_SOURCE_COLUMNS_SQL = [
  "ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ',
  "ALTER TABLE hr_application_steps ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE hr_application_steps ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ',
  // 正式站實爆 23502：既有 source 欄位可能是早期版本建的 nullable 版，
  // ADD COLUMN IF NOT EXISTS 不會修它，裡面留著 NULL，投影複製過去就撞
  // hr_application_steps.source NOT NULL。先清 NULL 再補 DEFAULT/NOT NULL。
  "UPDATE hr_worker_progress_steps SET source='' WHERE source IS NULL",
  "UPDATE hr_application_steps SET source='' WHERE source IS NULL",
  "ALTER TABLE hr_worker_progress_steps ALTER COLUMN source SET DEFAULT ''",
  'ALTER TABLE hr_worker_progress_steps ALTER COLUMN source SET NOT NULL',
  "ALTER TABLE hr_application_steps ALTER COLUMN source SET DEFAULT ''",
  'ALTER TABLE hr_application_steps ALTER COLUMN source SET NOT NULL',
];

// 有案件、但工作者層級還沒有體檢／訓練紀錄：用最近一筆尚未結案的案件（沒有就用最近一筆案件）的值。
export const BACKFILL_HEALTH_SQL = `INSERT INTO hr_worker_health_training(worker_id,medical_status,training_status,updated_by,updated_at)
  SELECT DISTINCT ON (c.worker_id) c.worker_id,c.medical_status,c.training_status,'system:backfill',NOW()
  FROM hr_cases c
  WHERE NOT EXISTS (SELECT 1 FROM hr_worker_health_training h WHERE h.worker_id=c.worker_id)
  ORDER BY c.worker_id,(c.status<>'closed') DESC,c.updated_at DESC,c.id DESC
  ON CONFLICT (worker_id) DO NOTHING`;

// 案件上有填過的申請程序、但工作者層級還沒有：用最近更新的尚未結案案件（沒有就用最近的案件）的值。
export const BACKFILL_STEPS_SQL = `INSERT INTO hr_worker_progress_steps(worker_id,step_key,started_on,completed_on,note,detail,updated_by,source,updated_at)
  SELECT DISTINCT ON (c.worker_id,s.step_key) c.worker_id,s.step_key,s.started_on,s.completed_on,COALESCE(s.note,''),COALESCE(s.detail,''),
    CASE WHEN COALESCE(s.updated_by,'')='' THEN 'system:backfill' ELSE s.updated_by END,'backfill',COALESCE(s.updated_at,NOW())
  FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id
  WHERE (s.started_on IS NOT NULL OR s.completed_on IS NOT NULL OR s.note<>'' OR s.detail<>'')
    AND NOT EXISTS (SELECT 1 FROM hr_worker_progress_steps w WHERE w.worker_id=c.worker_id AND w.step_key=s.step_key)
  ORDER BY c.worker_id,s.step_key,(c.status<>'closed') DESC,s.updated_at DESC,s.id DESC
  ON CONFLICT (worker_id,step_key) DO NOTHING`;

export const HEALTH_TRIGGER_SQL = [
  `CREATE OR REPLACE FUNCTION hr_sync_worker_health_to_cases() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE hr_cases SET medical_status=NEW.medical_status,training_status=NEW.training_status,updated_at=NOW()
        WHERE worker_id=NEW.worker_id AND status<>'closed'
          AND (medical_status IS DISTINCT FROM NEW.medical_status OR training_status IS DISTINCT FROM NEW.training_status);
      RETURN NULL;
    END; $$`,
  'DROP TRIGGER IF EXISTS hr_worker_health_sync_cases ON hr_worker_health_training',
  `CREATE TRIGGER hr_worker_health_sync_cases AFTER INSERT OR UPDATE OF medical_status,training_status ON hr_worker_health_training
    FOR EACH ROW EXECUTE FUNCTION hr_sync_worker_health_to_cases()`,
];

// 投影 trigger：進行中案件的投影列跟著工作者層走；缺列（舊案件沒種到）就補建。
// 已結案案件不碰（歷史凍結）。
const STEP_LABEL_CASE_SQL = `CASE NEW.step_key ${WORKER_PROGRESS_STEPS
  .map(([key, label]) => `WHEN '${key}' THEN '${label.replaceAll("'", "''")}'`).join(' ')} ELSE NEW.step_key END`;
export const STEPS_TRIGGER_SQL = [
  `CREATE OR REPLACE FUNCTION hr_sync_worker_steps_to_cases() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO hr_application_steps(case_id,step_key,label,started_on,completed_on,note,detail,updated_by,source,corrected_at,updated_at)
        SELECT c.id,NEW.step_key,${STEP_LABEL_CASE_SQL},NEW.started_on,NEW.completed_on,COALESCE(NEW.note,''),COALESCE(NEW.detail,''),
            COALESCE(NEW.updated_by,''),COALESCE(NEW.source,''),NEW.corrected_at,NOW()
          FROM hr_cases c WHERE c.worker_id=NEW.worker_id AND c.status<>'closed'
        ON CONFLICT(case_id,step_key) DO UPDATE SET started_on=EXCLUDED.started_on,completed_on=EXCLUDED.completed_on,
            note=EXCLUDED.note,detail=EXCLUDED.detail,updated_by=EXCLUDED.updated_by,
            source=EXCLUDED.source,corrected_at=EXCLUDED.corrected_at,updated_at=NOW()
          WHERE (hr_application_steps.started_on,hr_application_steps.completed_on,hr_application_steps.note,hr_application_steps.detail)
            IS DISTINCT FROM (EXCLUDED.started_on,EXCLUDED.completed_on,EXCLUDED.note,EXCLUDED.detail);
      RETURN NULL;
    END; $$`,
  'DROP TRIGGER IF EXISTS hr_worker_steps_sync_cases ON hr_worker_progress_steps',
  `CREATE TRIGGER hr_worker_steps_sync_cases AFTER INSERT OR UPDATE ON hr_worker_progress_steps
    FOR EACH ROW EXECUTE FUNCTION hr_sync_worker_steps_to_cases()`,
];

// 投影收斂（水位內只跑一次）：進行中案件投影與工作者層不一致的，以工作者層修齊。
// 注意：UPDATE 目標表別名 s 不能出現在 FROM 的 JOIN ON 裡（PG 42P01
// invalid reference to FROM-clause entry for table "s"），s 的條件要放 WHERE。
export const RECONCILE_PROJECTION_SQL = `UPDATE hr_application_steps s SET
    started_on=w.started_on,completed_on=w.completed_on,note=COALESCE(w.note,''),detail=COALESCE(w.detail,''),
    updated_by=COALESCE(w.updated_by,''),source=COALESCE(w.source,''),corrected_at=w.corrected_at,updated_at=NOW()
  FROM hr_cases c JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id
  WHERE c.id=s.case_id AND w.step_key=s.step_key AND c.status<>'closed'
    AND (s.started_on,s.completed_on,s.note,s.detail) IS DISTINCT FROM (w.started_on,w.completed_on,w.note,w.detail)`;

// 尚未結案、但和工作者層級不一致的案件（只回報）。
export const DRIFT_SQL = `SELECT
    (SELECT count(*)::int FROM hr_cases c JOIN hr_worker_health_training h ON h.worker_id=c.worker_id
      WHERE c.status<>'closed' AND (c.medical_status IS DISTINCT FROM h.medical_status OR c.training_status IS DISTINCT FROM h.training_status)) AS status_drift,
    (SELECT count(*)::int FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id
      JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id AND w.step_key=s.step_key
      WHERE c.status<>'closed' AND (s.started_on,s.completed_on,s.note,s.detail) IS DISTINCT FROM (w.started_on,w.completed_on,w.note,w.detail)) AS step_drift`;

const tableExists = async (client, table) => (await client.query('SELECT to_regclass($1) AS t', [`public.${table}`])).rows[0]?.t;

export async function syncWorkerStatusSchema(pool) {
  const client = await pool.connect();
  const log = [];
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727003)');
    for (const table of ['hr_cases', 'hr_worker_health_training', 'hr_application_steps', 'hr_worker_progress_steps']) {
      if (!(await tableExists(client, table))) { await client.query('ROLLBACK'); return ['skipped:missing_tables']; }
    }
    for (const sql of STEP_SOURCE_COLUMNS_SQL) await client.query(sql);
    // backfill＋投影收斂只跑一次（水位）：之後啟動只確保 trigger 與漂移計數，
    // 手動更正／撤銷／刪除的步驟不會被補資料復活。
    const run = (sql, params) => client.query(sql, params);
    const backfillDone = await migrationWatermarkDone(run,
      STEPS_SINGLE_SOURCE_WATERMARK.key, STEPS_SINGLE_SOURCE_WATERMARK.version);
    let detail = '';
    if (!backfillDone) {
      // 先補資料再建 trigger：補資料用的是案件上的值，不會反過來改到案件。
      const health = await client.query(BACKFILL_HEALTH_SQL);
      if (health.rowCount) log.push(`health_backfilled:${health.rowCount}`);
      const steps = await client.query(BACKFILL_STEPS_SQL);
      if (steps.rowCount) log.push(`steps_backfilled:${steps.rowCount}`);
      detail = `health_backfilled=${health.rowCount || 0},steps_backfilled=${steps.rowCount || 0}`;
    }
    for (const sql of [...HEALTH_TRIGGER_SQL, ...STEPS_TRIGGER_SQL]) await client.query(sql);
    if (!backfillDone) {
      const reconciled = await client.query(RECONCILE_PROJECTION_SQL);
      if (reconciled.rowCount) log.push(`projection_reconciled:${reconciled.rowCount}`);
      await markMigrationWatermark(run, STEPS_SINGLE_SOURCE_WATERMARK.key,
        STEPS_SINGLE_SOURCE_WATERMARK.version, `${detail},projection_reconciled=${reconciled.rowCount || 0}`);
    }
    const drift = (await client.query(DRIFT_SQL)).rows[0];
    if (drift.status_drift || drift.step_drift) log.push(`drift:status=${drift.status_drift},steps=${drift.step_drift}`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  if (log.length) console.info('hr_worker_status_sync', log.join(' '));
  return log;
}

export function ensureWorkerStatusSyncSchema(pool) {
  return migrateOnce('worker-status-sync', () => syncWorkerStatusSchema(pool));
}

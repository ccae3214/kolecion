// 申請程序單一事實來源的寫入層（第四輪第 16 項）：所有寫入入口共用，
// 不再各寫一份雙寫 SQL。規則見 hr-step-source.js。
// runner 可以是 pool、transaction client（.query 回 {rows}）或回傳 rows 的 run 函式。
import { WORKER_PROGRESS_STEPS } from './hr-worker-progress.js';

const rowsOf = result => (Array.isArray(result) ? result : result?.rows || []);
const asRun = runner => (typeof runner === 'function'
  ? runner
  : async (sql, params) => rowsOf(await runner.query(sql, params)));

export const stepLabelOf = stepKey =>
  WORKER_PROGRESS_STEPS.find(([key]) => key === stepKey)?.[1] || stepKey;

// 寫工作者層（唯一事實來源）；案件層投影由 trigger 同步到進行中案件。
// detailMode: 'set' 用傳入 detail；'preserve' 保留既有 detail（沒傳欄位的入口）。
// source 標記寫入來源（manual／batch／hire／approval_sync／document_precheck／
// case_inherit…）；手動清空已填日期時記 corrected_at 墓碑，
// 重新填上日期時清除墓碑。auto=true 的自動帶入不覆寫已有日期、
// 也不復活更正撤銷過的步驟（回傳 null 代表沒寫入）。
export async function writeWorkerStep(runner, {
  workerId, stepKey, startedOn = null, completedOn = null, note = '',
  detail = '', detailMode = 'set', actor = '', source = 'manual', auto = false,
} = {}) {
  const run = asRun(runner);
  const rows = await run(
    `INSERT INTO hr_worker_progress_steps(worker_id,step_key,started_on,completed_on,note,detail,updated_by,source,corrected_at,updated_at)
     VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,NULL,NOW())
     ON CONFLICT(worker_id,step_key) DO UPDATE SET
       started_on=EXCLUDED.started_on,
       completed_on=EXCLUDED.completed_on,
       note=EXCLUDED.note,
       detail=CASE WHEN $9::boolean THEN hr_worker_progress_steps.detail ELSE EXCLUDED.detail END,
       updated_by=EXCLUDED.updated_by,
       source=EXCLUDED.source,
       corrected_at=CASE
         WHEN EXCLUDED.started_on IS NULL AND EXCLUDED.completed_on IS NULL
           AND (hr_worker_progress_steps.started_on IS NOT NULL OR hr_worker_progress_steps.completed_on IS NOT NULL)
           THEN NOW()
         WHEN EXCLUDED.started_on IS NOT NULL OR EXCLUDED.completed_on IS NOT NULL THEN NULL
         ELSE hr_worker_progress_steps.corrected_at END,
       updated_at=NOW()
     ${auto ? `WHERE hr_worker_progress_steps.completed_on IS NULL
       AND hr_worker_progress_steps.corrected_at IS NULL` : ''}
     RETURNING *`,
    [workerId, stepKey, startedOn || null, completedOn || null, note || '',
      detail || '', actor || '', source || 'manual', detailMode === 'preserve'],
  );
  return rows[0] || null;
}

// 從案件入口寫一步：進行中案件寫工作者層（trigger 投影回案件層，再讀回投影列
// 維持既有回傳形狀）；已結案案件只更正自己的歷史列，不回寫工作者層。
// caseRow 需含 id／worker_id／status（權限檢查由呼叫端先做）。
export async function writeCaseStep(runner, caseRow, step) {
  const run = asRun(runner);
  const label = stepLabelOf(step.stepKey);
  if (caseRow.status === 'closed') {
    const rows = await run(
      `INSERT INTO hr_application_steps(case_id,step_key,label,started_on,completed_on,note,detail,updated_by,source,corrected_at,updated_at)
       VALUES($1,$2,$3,$4::date,$5::date,$6,$7,$8,'case_history_correction',
         CASE WHEN $4::date IS NULL AND $5::date IS NULL THEN NOW() ELSE NULL END,NOW())
       ON CONFLICT(case_id,step_key) DO UPDATE SET
         started_on=EXCLUDED.started_on, completed_on=EXCLUDED.completed_on,
         note=EXCLUDED.note,
         detail=CASE WHEN $9::boolean THEN hr_application_steps.detail ELSE EXCLUDED.detail END,
         updated_by=EXCLUDED.updated_by, source=EXCLUDED.source,
         corrected_at=CASE
           WHEN EXCLUDED.started_on IS NULL AND EXCLUDED.completed_on IS NULL
             AND (hr_application_steps.started_on IS NOT NULL OR hr_application_steps.completed_on IS NOT NULL)
             THEN NOW()
           WHEN EXCLUDED.started_on IS NOT NULL OR EXCLUDED.completed_on IS NOT NULL THEN NULL
           ELSE hr_application_steps.corrected_at END,
         updated_at=NOW()
       RETURNING *, 'case_history' AS step_source`,
      [caseRow.id, step.stepKey, label, step.startedOn || null, step.completedOn || null,
        step.note || '', step.detail || '', step.actor || '', step.detailMode === 'preserve'],
    );
    return rows[0] || null;
  }
  await writeWorkerStep(run, { workerId: caseRow.worker_id, ...step });
  // 投影列：trigger 已同步；若案件建立時沒種到這一步（舊案件），補投影列。
  const rows = await run(
    `INSERT INTO hr_application_steps(case_id,step_key,label,started_on,completed_on,note,detail,updated_by,source,corrected_at,updated_at)
     SELECT $1,$2,$3,w.started_on,w.completed_on,w.note,w.detail,w.updated_by,w.source,w.corrected_at,NOW()
     FROM hr_worker_progress_steps w WHERE w.worker_id=$4 AND w.step_key=$2
     ON CONFLICT(case_id,step_key) DO UPDATE SET
       started_on=EXCLUDED.started_on, completed_on=EXCLUDED.completed_on,
       note=EXCLUDED.note, detail=EXCLUDED.detail, updated_by=EXCLUDED.updated_by,
       source=EXCLUDED.source, corrected_at=EXCLUDED.corrected_at, updated_at=NOW()
     RETURNING *, 'worker' AS step_source`,
    [caseRow.id, step.stepKey, label, caseRow.worker_id],
  );
  return rows[0] || null;
}

// 建案投影：把工作者層既有步驟複製進新案件的投影列（只補空白列，
// 案件已有值不覆寫——新案件種子列都是空白，trigger 已同步的也一樣）。
// 回傳補上的步數。
export async function projectWorkerStepsToCase(runner, { caseId, workerId } = {}) {
  const run = asRun(runner);
  const rows = await run(
    `UPDATE hr_application_steps s SET
       started_on=w.started_on, completed_on=w.completed_on, note=w.note, detail=w.detail,
       updated_by=CASE WHEN w.updated_by='' THEN 'system:case-inherit' ELSE w.updated_by END,
       source=w.source, corrected_at=w.corrected_at, updated_at=NOW()
     FROM hr_worker_progress_steps w
     WHERE s.case_id=$1 AND w.worker_id=$2 AND w.step_key=s.step_key
       AND s.started_on IS NULL AND s.completed_on IS NULL AND s.note='' AND s.detail=''
       AND (w.started_on IS NOT NULL OR w.completed_on IS NOT NULL OR w.note<>'' OR w.detail<>'')
     RETURNING s.step_key`,
    [caseId, workerId],
  );
  return rows.length;
}

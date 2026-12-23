// 建案繼承訓練狀態與進度步驟（第 9 項）：先結訓／取證、後建案時，
// 案件不再卡在「訓練」階段——建案當下就把既有事實複製進來：
//   1. training_status：工作者層級狀態與報名班別推導（結訓日、批次 issued 名單、CAV 核准）取較後面者，
//      寫回工作者層級（trigger 同步未結案案件）並直接寫入新案件（trigger 只在工作者層變動時觸發）。
//   2. 既有工作者層步驟投影到案件層（只補空白，不覆寫案件已有日期）。
//   3. training 步驟自動帶班別日期寫工作者層（開始日＝最早開班、完成日＝最晚結訓且已過；
//      更正撤銷過的不復活），再投影到新案件。
//   4. 批次／CAV 證據先同步進個人取證紀錄，再投影案件必備證照（唯一路徑，可退回）。
// runner 可以是 pool、transaction client（.query 回 {rows}）或回傳 rows 的 run 函式。
// 在交易中呼叫時所有查詢都先確認資料表存在（to_regclass），不會因缺表讓交易中止。
import { deriveTrainingStatus, taipeiToday, TRAINING_STATUS_RANK } from './hr-training-auto-status.js';
import { TRAINING_EVIDENCE_SQL } from './hr-training-evidence.js';
import { projectCertificationRecordsToCases, syncBatchCertificationRecords, syncCavCertificationRecord } from './hr-certification-record.js';
import { projectWorkerStepsToCase, writeWorkerStep } from './hr-step-source-store.js';

const rowsOf = result => (Array.isArray(result) ? result : result.rows || []);

export async function inheritTrainingOnCaseCreate(runner, { caseId, workerId, today = taipeiToday() } = {}) {
  if (!caseId || !workerId) return { trainingStatus: null, stepsCopied: 0 };
  const query = typeof runner === 'function' ? runner : (sql, params) => runner.query(sql, params);
  const run = async (sql, params) => rowsOf(await query(sql, params));

  // 1) 訓練狀態：工作者層級手動狀態為底，報名推導較後面就採用推導（先結訓後建案的關鍵）。
  const [health] = await run('SELECT training_status FROM hr_worker_health_training WHERE worker_id=$1', [workerId]);
  let status = TRAINING_STATUS_RANK[health?.training_status] === undefined ? 'not_scheduled' : health.training_status;
  let classes = [];
  let certificateApproved = false;
  const [tcReady] = await run(`SELECT to_regclass('hr_tc_enrollments') IS NOT NULL
    AND to_regclass('hr_tc_batch_students') IS NOT NULL
    AND to_regclass('hr_tc_batches') IS NOT NULL
    AND to_regclass('hr_tc_classes') IS NOT NULL
    AND to_regclass('hr_tc_certifications') IS NOT NULL
    AND to_regclass('hr_tc_certification_records') IS NOT NULL AS ready,
    to_regclass('hr_worker_documents') IS NOT NULL AS docs_ready`);
  if (tcReady?.ready) {
    const [evidence] = await run(`SELECT ${TRAINING_EVIDENCE_SQL} FROM hr_workers w WHERE w.id=$1`, [workerId]);
    classes = evidence?.enrolled_classes || [];
    certificateApproved = Boolean(evidence?.certificate_approved);
    if (classes.length) {
      const derived = deriveTrainingStatus({
        manualStatus: status, classes, certificateApproved, today,
        evidence: evidence?.learning_evidence || null,
      });
      if ((TRAINING_STATUS_RANK[derived.status] ?? 0) > (TRAINING_STATUS_RANK[status] ?? 0)) status = derived.status;
    }
  }
  if (status !== 'not_scheduled') {
    await run(`INSERT INTO hr_worker_health_training(worker_id,training_status,updated_by,updated_at)
      VALUES($1,$2,'system:case-inherit',NOW())
      ON CONFLICT(worker_id) DO UPDATE SET training_status=EXCLUDED.training_status,
        updated_by=EXCLUDED.updated_by,updated_at=NOW()
      WHERE hr_worker_health_training.training_status IS DISTINCT FROM EXCLUDED.training_status`,
    [workerId, status]);
    await run('UPDATE hr_cases SET training_status=$2,updated_at=NOW() WHERE id=$1 AND training_status IS DISTINCT FROM $2',
      [caseId, status]);
  }

  // 2) 工作者層步驟投影進新案件（單一事實來源的投影，只補空白列）。
  const stepsCopied = await projectWorkerStepsToCase(run, { caseId, workerId });

  // 3) training 步驟自動帶班別日期：寫工作者層（只補空白、更正撤銷過的不復活），
  //    trigger 投影到新案件；工作者層已有訓練日期時投影已在第 2 步完成。
  if (classes.length) {
    const starts = classes.map(item => item.start).filter(Boolean).sort();
    const ends = classes.map(item => item.end).filter(Boolean);
    const lastEnd = ends.length === classes.length ? ends.sort().at(-1) : '';
    if (starts.length) {
      const [existing] = await run(
        'SELECT started_on,completed_on,corrected_at FROM hr_worker_progress_steps WHERE worker_id=$1 AND step_key=$2',
        [workerId, 'training']);
      if (!existing || (!existing.started_on && !existing.completed_on && !existing.corrected_at)) {
        await writeWorkerStep(run, { workerId, stepKey: 'training',
          startedOn: starts[0], completedOn: lastEnd && lastEnd < today ? lastEnd : null,
          actor: 'system:case-inherit', source: 'case_inherit', auto: true });
        await projectWorkerStepsToCase(run, { caseId, workerId });
      }
    }
  }

  // 4) 必備證照：證據先同步進個人紀錄（批次名單／CAV 核准，更正過的不覆寫），
  // 再投影到新案件（唯一路徑）；更正撤銷過的取證不會被建案繼承推回去。
  if (tcReady?.ready) {
    const batchRows = await run(`SELECT DISTINCT b.id FROM hr_tc_batches b
      JOIN hr_tc_enrollments en ON en.class_id=b.class_id
      WHERE en.worker_id=$1 AND b.status IN ('submitted','issued')`, [workerId]);
    for (const batch of batchRows) await syncBatchCertificationRecords(run, batch.id);
    if (tcReady.docs_ready) {
      const [cav] = await run(`SELECT EXISTS(SELECT 1 FROM hr_worker_documents d
        WHERE d.worker_id=$1 AND d.name='CAV／NC2 TESDA' AND d.applicable AND d.status='approved') AS approved`, [workerId]);
      if (cav?.approved) await syncCavCertificationRecord(run, workerId, true);
    }
    await projectCertificationRecordsToCases(run, workerId);
  }

  return { trainingStatus: status, stepsCopied };
}

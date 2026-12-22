// 建案繼承訓練狀態與進度步驟（第 9 項）：先結訓／取證、後建案時，
// 案件不再卡在「訓練」階段——建案當下就把既有事實複製進來：
//   1. training_status：工人層級狀態與報名班別推導（結訓日、批次 issued 名單、CAV 核准）取較後面者，
//      寫回工人層級（trigger 同步未結案案件）並直接寫入新案件（trigger 只在工人層變動時觸發）。
//   2. 既有 worker 層進度步驟日期複製到案件層（只補空白，不覆寫案件已有日期）。
//   3. 案件層 training 步驟自動帶班別日期（開始日＝最早開班、完成日＝最晚結訓且已過）。
//   4. 已取證證據同步推進案件必備證照（第 10 項，名稱對照不到不推）。
// runner 可以是 pool、transaction client（.query 回 {rows}）或回傳 rows 的 run 函式。
// 在交易中呼叫時所有查詢都先確認資料表存在（to_regclass），不會因缺表讓交易中止。
import { deriveTrainingStatus, taipeiToday, TRAINING_STATUS_RANK } from './hr-training-auto-status.js';
import { TRAINING_EVIDENCE_SQL } from './hr-training-evidence.js';
import { advanceCaseCertificationsFromTraining } from './hr-requirements.js';
import { projectCertificationRecordsToCases } from './hr-certification-record.js';

const rowsOf = result => (Array.isArray(result) ? result : result.rows || []);

export async function inheritTrainingOnCaseCreate(runner, { caseId, workerId, today = taipeiToday() } = {}) {
  if (!caseId || !workerId) return { trainingStatus: null, stepsCopied: 0 };
  const query = typeof runner === 'function' ? runner : (sql, params) => runner.query(sql, params);
  const run = async (sql, params) => rowsOf(await query(sql, params));

  // 1) 訓練狀態：工人層級手動狀態為底，報名推導較後面就採用推導（先結訓後建案的關鍵）。
  const [health] = await run('SELECT training_status FROM hr_worker_health_training WHERE worker_id=$1', [workerId]);
  let status = TRAINING_STATUS_RANK[health?.training_status] === undefined ? 'not_scheduled' : health.training_status;
  let classes = [];
  let certificateApproved = false;
  let cavApproved = false;
  const [tcReady] = await run(`SELECT to_regclass('hr_tc_enrollments') IS NOT NULL
    AND to_regclass('hr_tc_batch_students') IS NOT NULL
    AND to_regclass('hr_tc_certification_records') IS NOT NULL AS ready`);
  if (tcReady?.ready) {
    const [evidence] = await run(`SELECT ${TRAINING_EVIDENCE_SQL} FROM hr_workers w WHERE w.id=$1`, [workerId]);
    classes = evidence?.enrolled_classes || [];
    certificateApproved = Boolean(evidence?.certificate_approved);
    // certificate_approved 現在含任何個人紀錄 obtained；CAV 專屬推進只認 CAV 來源紀錄。
    cavApproved = (evidence?.certification_records || []).some(
      record => record.status === 'obtained' && ['cav_document', 'backfill_cav'].includes(record.source));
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

  // 2) worker 層進度步驟 → 案件層（只補空白列，案件已有日期／備註不覆寫）。
  const copied = await run(`UPDATE hr_application_steps s SET
      started_on=w.started_on, completed_on=w.completed_on, note=w.note, detail=w.detail,
      updated_by=CASE WHEN w.updated_by='' THEN 'system:case-inherit' ELSE w.updated_by END, updated_at=NOW()
    FROM hr_worker_progress_steps w
    WHERE s.case_id=$1 AND w.worker_id=$2 AND w.step_key=s.step_key
      AND s.started_on IS NULL AND s.completed_on IS NULL AND s.note='' AND s.detail=''
      AND (w.started_on IS NOT NULL OR w.completed_on IS NOT NULL OR w.note<>'' OR w.detail<>'')
    RETURNING s.step_key`, [caseId, workerId]);

  // 3) 案件層 training 步驟自動帶班別日期（仍空白才補；結訓日已過才帶完成日，與進度頁自動帶入一致）。
  if (classes.length) {
    const starts = classes.map(item => item.start).filter(Boolean).sort();
    const ends = classes.map(item => item.end).filter(Boolean);
    const lastEnd = ends.length === classes.length ? ends.sort().at(-1) : '';
    if (starts.length) {
      await run(`UPDATE hr_application_steps SET started_on=$2::date,
          completed_on=CASE WHEN $3::date IS NOT NULL THEN $3::date ELSE completed_on END,
          updated_by='system:case-inherit',updated_at=NOW()
        WHERE case_id=$1 AND step_key='training' AND started_on IS NULL AND completed_on IS NULL`,
      [caseId, starts[0], lastEnd && lastEnd < today ? lastEnd : null]);
    }
  }

  // 4) 必備證照：批次已 issued（名單內）或 CAV 核准的證照名稱對照後推進到已取得；送件中推進到考照中。
  const issuedNames = classes.filter(item => item.issued).map(item => item.certification_name).filter(Boolean);
  const submittedNames = classes.filter(item => item.submitted && !item.issued).map(item => item.certification_name).filter(Boolean);
  if (submittedNames.length) {
    await advanceCaseCertificationsFromTraining(run, workerId, { certificationNames: submittedNames, stage: 'assessment', source: 'system:case-inherit' });
  }
  if (issuedNames.length || cavApproved) {
    await advanceCaseCertificationsFromTraining(run, workerId, {
      certificationNames: issuedNames, cavApproved, source: 'system:case-inherit',
    });
  }
  // 個人取證紀錄投影（第 14 項）：新案件的必備證照直接繼承個人紀錄推導結果並標來源。
  if (tcReady?.ready) await projectCertificationRecordsToCases(run, workerId).catch(() => 0);

  return { trainingStatus: status, stepsCopied: copied.length };
}

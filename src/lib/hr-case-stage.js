// 案件階段的資料庫輔助函式：把案件目前的文件、證照、訓練、體檢與申請程序整理後，
// 交給 hr-case-flow.js 的 computeCaseStage 計算，再寫回 hr_cases.stage。
// run(sql, params) 要回傳資料列陣列；在交易中請傳入 async (sql, params) => (await client.query(sql, params)).rows。
import { computeCaseStage, summarizeSteps } from '@/lib/hr-case-flow';
import { entryGateClosedSql } from '@/lib/hr-requirements';
import { workerArrivedSql } from './hr-step-source.js';

export async function refreshCaseStage(run, caseId) {
  const [state] = await run(`SELECT c.stage AS previous_stage,c.medical_status,c.training_status,
    ${entryGateClosedSql('c.worker_id')} AS gate_closed,
    EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=c.worker_id AND d.required AND d.applicable AND d.status<>'approved') AS documents_open,
    EXISTS(SELECT 1 FROM hr_case_certifications k WHERE k.case_id=c.id AND k.status<>'obtained') AS certification_open
    FROM hr_cases c WHERE c.id=$1`, [caseId]);
  if (!state) return null;
  // 階段看有效步驟：進行中案件以工作者層為準（投影同步前的瞬間也正確），
  // 已結案看歷史列，工作者層沒列才用案件舊值；工作者層有、投影缺的步驟也算。
  const steps = await run(`SELECT step_key,completed_on FROM (
      SELECT s.step_key,
        CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.completed_on ELSE s.completed_on END AS completed_on
      FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id
      LEFT JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id AND w.step_key=s.step_key
      WHERE s.case_id=$1
      UNION ALL
      SELECT w.step_key,w.completed_on FROM hr_worker_progress_steps w
      JOIN hr_cases c ON c.worker_id=w.worker_id AND c.id=$1 AND c.status<>'closed'
      WHERE NOT EXISTS (SELECT 1 FROM hr_application_steps s WHERE s.case_id=$1 AND s.step_key=w.step_key)
    ) effective WHERE completed_on IS NOT NULL`, [caseId]);
  const stage = computeCaseStage({
    gateClosed: state.gate_closed,
    documentsOpen: state.documents_open,
    certificationOpen: state.certification_open,
    trainingStatus: state.training_status,
    medicalStatus: state.medical_status,
    ...summarizeSteps(steps),
  });
  await run('UPDATE hr_cases SET stage=$2,updated_at=NOW() WHERE id=$1', [caseId, stage]);
  // 往前進到下一個「完整進度」（訓練完成、OEC 與簽證完成、全部完成）時，延後通知相關會員（不阻塞、失敗不影響階段計算）。
  // 階段退回（第二輪第 12 項）也要通知菲律賓仲介＋雇主摘要，不再靜默退回。
  if (state.previous_stage && state.previous_stage !== stage) {
    import('@/lib/hr-member-notices')
      .then(notices => {
        notices.queueStageMilestoneNotice({ caseId, fromStage: state.previous_stage, toStage: stage });
        notices.queueStageRetreatNotice({ caseId, fromStage: state.previous_stage, toStage: stage });
      })
      .catch(() => {});
  }
  return stage;
}

// 工作者的文件或進度有變動時，重算他所有案件的階段。
export async function refreshWorkerCases(run, workerId, { openOnly = false } = {}) {
  const sql = openOnly
    ? "SELECT id FROM hr_cases WHERE worker_id=$1 AND status<>'closed' ORDER BY id FOR UPDATE"
    : 'SELECT id FROM hr_cases WHERE worker_id=$1';
  for (const row of await run(sql, [workerId])) await refreshCaseStage(run, row.id);
}

// 工作者層級（尚未建案也能記錄）的「是否已入境」：工作者層實際入境為準，舊資料 fallback。
export async function workerHasArrived(run, workerId) {
  const [row] = await run(`SELECT ${workerArrivedSql(1)} AS arrived`, [workerId]);
  return Boolean(row?.arrived);
}

// 期限全鏈風險的資料讀取（第二輪第 16 項）：每筆報名一列，把結訓／考證／
// 取證（班別＋個人紀錄）、PDOS／OEC／機票／預定／實際入境（工作者層單一來源，
// 案件層只補舊資料）、案件與需求單期限湊齊，交給 hr-tc-deadline-chain
// 純函式推算。中心今天頁（限本中心）與定時預警（全站）共用同一份查詢，
// 口徑一致。只讀，不寫任何資料、不擋流程。
import { deadlineChain } from './hr-tc-deadline-chain.js';
import { logError } from './hr-error.js';

// 工作者層單一事實來源為準（含已清空的更正，不 fallback）；工作者層沒列才看案件舊值。
const stepDateSql = key => `to_char(COALESCE(
    (SELECT completed_on FROM hr_worker_progress_steps
      WHERE worker_id=e.worker_id AND step_key='${key}'),
    (SELECT s.completed_on FROM hr_application_steps s
      WHERE s.case_id=cs.id AND s.step_key='${key}'
        AND NOT EXISTS (SELECT 1 FROM hr_worker_progress_steps w
          WHERE w.worker_id=e.worker_id AND w.step_key='${key}'))
  ),'YYYY-MM-DD')`;

// centerId 有給 → 只讀該中心班別；沒給 → 全站（定時預警用，呼叫端自行限窗）。
export function deadlineChainSql(centerId) {
  return `SELECT e.id AS enrollment_id, e.worker_id, w.name AS worker_name,
      cl.id AS class_id, cl.name AS class_name, cl.center_id,
      to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
      to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date,
      to_char(cl.certificate_issue_date,'YYYY-MM-DD') AS cert_planned_date,
      to_char(rec.issued_date,'YYYY-MM-DD') AS cert_issued_date,
      (rec.status='obtained') AS certified,
      ${stepDateSql('pdos')} AS pdos_date,
      ${stepDateSql('oec')} AS oec_date,
      ${stepDateSql('ticket')} AS ticket_date,
      ${stepDateSql('expected_entry')} AS expected_entry_date,
      ${stepDateSql('actual_entry')} AS actual_entry_date,
      cs.id AS case_id,
      to_char(cs.expected_start_date,'YYYY-MM-DD') AS case_expected_start_date,
      to_char(jo.expected_start_date,'YYYY-MM-DD') AS order_expected_start_date,
      to_char(jo.issue_date,'YYYY-MM-DD') AS order_issue_date
    FROM hr_tc_enrollments e
    JOIN hr_tc_classes cl ON cl.id=e.class_id
    JOIN hr_workers w ON w.id=e.worker_id
    LEFT JOIN LATERAL (SELECT id, expected_start_date FROM hr_cases
      WHERE worker_id=e.worker_id AND status<>'closed' ORDER BY id DESC LIMIT 1) cs ON TRUE
    LEFT JOIN LATERAL (SELECT status, issued_date FROM hr_tc_certification_records
      WHERE worker_id=e.worker_id AND class_id=cl.id
      ORDER BY (status='obtained') DESC, updated_at DESC LIMIT 1) rec ON TRUE
    LEFT JOIN LATERAL (SELECT jo2.expected_start_date, jo2.issue_date
      FROM hr_job_order_candidates jc
      JOIN hr_job_order_routes jr ON jr.id=jc.route_id
      JOIN hr_job_order_agencies ja ON ja.id=jr.order_agency_id
      JOIN hr_job_orders jo2 ON jo2.id=ja.job_order_id
      WHERE jc.case_id=cs.id ORDER BY jc.id LIMIT 1) jo ON TRUE
    ${centerId ? 'WHERE cl.center_id=$1' : ''}
    ORDER BY e.id`;
}

export const chainInputOfRow = (row, today) => ({
  today,
  trainingEndDate: row.training_end_date,
  examDate: row.exam_date,
  certPlannedDate: row.cert_planned_date,
  certIssuedDate: row.cert_issued_date,
  certified: Boolean(row.certified),
  pdosDate: row.pdos_date,
  oecDate: row.oec_date,
  ticketDate: row.ticket_date,
  expectedEntryDate: row.expected_entry_date,
  actualEntryDate: row.actual_entry_date,
  caseExpectedStartDate: row.case_expected_start_date,
  orderExpectedStartDate: row.order_expected_start_date,
  orderIssueDate: row.order_issue_date,
});

// 讀列並逐筆推算；資料表還沒建（新站）回空陣列，不擋其他功能。
export async function readDeadlineChains(run, { centerId = null, today, onError } = {}) {
  let rows;
  try {
    rows = await run(deadlineChainSql(centerId), centerId ? [centerId] : []);
  } catch (error) {
    // 回空但要現形（盲點 7）：記 log，呼叫端可用 onError 標 degraded。
    logError('hr_deadline_chains_read_failed', error, { centerId });
    onError?.(error);
    return [];
  }
  return (rows || []).map(row => ({ ...row, chain: deadlineChain(chainInputOfRow(row, today)) }));
}

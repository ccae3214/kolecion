// 撤銷錄用：把「面試錄用」建立的案件退回媒合階段（只有系統管理者可以用）。
//
// 做了什麼（同一個交易，全部成功或全部不動）：
//   1. 這位人選在需求單上的狀態從「已錄用」改回「指定中」，解除與案件的連結、清掉面試時間
//   2. 刪除這件案件（待辦、操作紀錄、證照與申請程序會一起刪；工作者的文件與雇主資料保留）
//   3. 刪掉錄用時自動帶入的「配工／雇主面試日期」（只刪系統自動帶入、而且工作者沒有其他進行中案件時）
//   4. 需求單如果已額滿，重新開放，雇主可以繼續挑選
// 和「刪除案件」不同：人選不會被標成「錄用已取消」，仍留在這張需求單的指定名單裡，之後可以再安排面試或錄用。
// 已登記雇主付訂金的錄用不能撤銷（要先取消訂金登記）；不是由需求單錄用建立的案件請改用「刪除案件」。
export const HIRE_REVERT_ERRORS = {
  forbidden: '僅系統管理者可以撤銷錄用。',
  bad_case: '案件編號不正確。',
  case_not_found: '找不到案件。',
  not_from_order: '這件案件不是由需求單的面試錄用建立的，無法退回媒合。若要移除案件請改用「刪除案件」。',
  deposit_paid: '這位工作者的雇主訂金已登記為已付款，請先取消訂金登記，再撤銷錄用。',
  server: '操作失敗，請稍後再試。',
};

// 錄用時自動帶入「配工／雇主面試日期」使用的備註（寫在 api/hr/route.js 的面試錄用流程），撤銷時用同一句比對。
export const autoMatchNote = orderId => `由需求單 #${orderId} 面試錄用自動帶入`;

const fail = (status, code) => ({ status, body: { error: HIRE_REVERT_ERRORS[code], code } });
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;

export async function revertHire(pool, caseId) {
  if (!validId(caseId)) return fail(400, 'bad_case');
  const id = Number(caseId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id,case_number,worker_id FROM hr_cases WHERE id=$1 FOR UPDATE', [id]);
    const row = found.rows?.[0];
    if (!row) { await client.query('ROLLBACK'); return fail(404, 'case_not_found'); }
    const hire = (await client.query(`SELECT cand.id,cand.worker_id,cand.deposit_paid_at,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,e.name AS employer_name,w.name AS worker_name,w.agency_id AS ph_agency_id
        FROM hr_job_order_candidates cand
        JOIN hr_job_order_routes r ON r.id=cand.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        JOIN hr_job_orders o ON o.id=oa.job_order_id JOIN hr_employers e ON e.id=o.employer_id JOIN hr_workers w ON w.id=cand.worker_id
        WHERE cand.case_id=$1 AND cand.status='passed' FOR UPDATE OF cand,o`, [id])).rows?.[0];
    if (!hire) { await client.query('ROLLBACK'); return fail(409, 'not_from_order'); }
    if (hire.deposit_paid_at) { await client.query('ROLLBACK'); return fail(409, 'deposit_paid'); }
    // 先解除連結再刪案件（candidates.case_id 有外鍵）。
    await client.query("UPDATE hr_job_order_candidates SET status='proposed',case_id=NULL,interview_at=NULL,updated_at=NOW() WHERE id=$1", [hire.id]);
    await client.query('DELETE FROM hr_cases WHERE id=$1', [id]);
    await client.query(`DELETE FROM hr_worker_progress_steps WHERE worker_id=$1 AND step_key='match_date' AND note=$2
        AND NOT EXISTS(SELECT 1 FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed')`, [hire.worker_id, autoMatchNote(hire.job_order_id)]);
    await client.query("UPDATE hr_job_orders SET status='open',updated_at=NOW() WHERE id=$1 AND status='filled'", [hire.job_order_id]);
    await client.query('COMMIT');
    return { status: 200, body: { ok: true, caseId: id, caseNumber: row.case_number, workerId: hire.worker_id, workerName: hire.worker_name, orderId: hire.job_order_id, candidateId: hire.id, employerId: hire.employer_id, employerName: hire.employer_name, twAgencyId: hire.taiwan_agency_id, phAgencyId: hire.ph_agency_id } };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// 核准函日期單一來源（第三輪第 9 項）。
//
// 同一張核准函的日期以前要填三次、互不同步：
//   1. 需求單發文日      hr_job_orders.issue_date
//   2. 進度步驟發函日    contract_issue（hr_worker_progress_steps＋hr_application_steps）
//   3. 雇主文件核准日期  hr_employer_documents.approval_date（doc_type='approval_letter'）
// 到期提醒只認步驟那份（hr-expiry-reminders-store 讀 contract_issue）。
//
// 現在任一處填了非空日期，就同步到其餘兩處（填一處同步三處）。
// 清空不連動：把某一處清掉不代表其他處也錯了，避免誤刪；要改日期直接填新日期即可。
// 同步範圍以「雇主」為界：一位雇主同一時間通常只有一張核准函，
// 所以雇主底下未取消的需求單、未結案案件的工作者步驟、核准函文件都一起更新。
// 若同一雇主有多張不同日期的核准函並行，最後填的那個日期會覆蓋其他處——
// 這是刻意的取捨（單一來源），畫面文案也這樣說明。
//
// run(sql, params) 回傳 rows 陣列（與 hr-case-stage 的 refreshWorkerCases 同一種介面）；
// 呼叫端在自己的 transaction 內傳 client 版，同步與原操作一起 commit／rollback。

const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// 把日期寫進雇主底下的需求單發文日＋雇主文件核准日期（不含步驟）。
async function syncOrderAndDocument(run, employerId, date) {
  if (!employerId) return;
  await run(
    `UPDATE hr_job_orders SET issue_date=$2::date, updated_at=NOW()
     WHERE employer_id=$1 AND status<>'cancelled' AND issue_date IS DISTINCT FROM $2::date`,
    [employerId, date],
  );
  await run(
    `UPDATE hr_employer_documents SET approval_date=$2::date
     WHERE employer_id=$1 AND doc_type='approval_letter' AND approval_date IS DISTINCT FROM $2::date`,
    [employerId, date],
  );
}

// 把日期寫進這些工作者的 contract_issue 步驟（工作者層級＋未結案案件層級）。
async function syncStepsForWorkers(run, workerIds, date, actor) {
  const ids = [...new Set((workerIds || []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return;
  await run(
    `INSERT INTO hr_worker_progress_steps(worker_id, step_key, completed_on, updated_by, updated_at)
     SELECT id, 'contract_issue', $2::date, $3, NOW() FROM hr_workers WHERE id = ANY($1::bigint[])
     ON CONFLICT(worker_id, step_key) DO UPDATE
       SET completed_on=EXCLUDED.completed_on, updated_by=EXCLUDED.updated_by, updated_at=NOW()
       WHERE hr_worker_progress_steps.completed_on IS DISTINCT FROM EXCLUDED.completed_on`,
    [ids, date, actor || ''],
  );
  await run(
    `INSERT INTO hr_application_steps(case_id, step_key, label, completed_on, updated_by, updated_at)
     SELECT c.id, 'contract_issue', '核准函（合約）發函日', $2::date, $3, NOW()
     FROM hr_cases c WHERE c.worker_id = ANY($1::bigint[]) AND c.status<>'closed'
     ON CONFLICT(case_id, step_key) DO UPDATE
       SET completed_on=EXCLUDED.completed_on, updated_by=EXCLUDED.updated_by, updated_at=NOW()
       WHERE hr_application_steps.completed_on IS DISTINCT FROM EXCLUDED.completed_on`,
    [ids, date, actor || ''],
  );
}

async function employerWorkerIds(run, employerId) {
  const rows = await run(
    `SELECT DISTINCT worker_id FROM hr_cases WHERE employer_id=$1 AND status<>'closed'`,
    [employerId],
  );
  return rows.map(row => row.worker_id);
}

// 從需求單發文日同步：步驟（這張單錄用案件的工作者；還沒有案件就先同步雇主文件）＋雇主文件。
export async function syncApprovalDateFromOrder(run, { orderId, date, actor = '' } = {}) {
  if (!validDate(date) || !orderId) return false;
  const orders = await run('SELECT employer_id FROM hr_job_orders WHERE id=$1', [orderId]);
  const employerId = orders[0]?.employer_id;
  if (!employerId) return false;
  await syncOrderAndDocument(run, employerId, date);
  const workers = await run(
    `SELECT DISTINCT c.worker_id
     FROM hr_job_order_candidates cand
     JOIN hr_job_order_routes r ON r.id=cand.route_id
     JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
     JOIN hr_cases c ON c.id=cand.case_id
     WHERE oa.job_order_id=$1 AND c.status<>'closed'`,
    [orderId],
  );
  await syncStepsForWorkers(run, workers.map(row => row.worker_id), date, actor);
  return true;
}

// 從雇主文件核准日期同步：需求單發文日＋雇主未結案案件工作者的步驟。
export async function syncApprovalDateFromEmployer(run, { employerId, date, actor = '' } = {}) {
  if (!validDate(date) || !employerId) return false;
  await syncOrderAndDocument(run, employerId, date);
  await syncStepsForWorkers(run, await employerWorkerIds(run, employerId), date, actor);
  return true;
}

// 從進度步驟發函日同步：這位工作者未結案案件的雇主底下，需求單＋雇主文件一起更新；
// 同雇主其他工作者的步驟也一起（同一張函）。
export async function syncApprovalDateFromWorker(run, { workerId, date, actor = '' } = {}) {
  if (!validDate(date) || !workerId) return false;
  const employers = await run(
    `SELECT DISTINCT employer_id FROM hr_cases WHERE worker_id=$1 AND status<>'closed'`,
    [workerId],
  );
  for (const { employer_id: employerId } of employers) {
    await syncOrderAndDocument(run, employerId, date);
    await syncStepsForWorkers(run, await employerWorkerIds(run, employerId), date, actor);
  }
  return employers.length > 0;
}

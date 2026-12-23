// 批次文件審核（第四輪第 10 項）：後端單一交易一次審多份（核准或退回），
// 取代前端 4 處逐份打 review API。權限與單份 review 相同（管理員或菲律賓仲介看自己工作者）。
// 單份不合格（已更新／不在待審／無權）只跳過該份並回報，其餘照常提交（savepoint 隔離）。
// 通知與階段重算以「工作者」為單位各做一次，不再逐份重算。
import { entryGateClosedSql } from './hr-requirements.js';
import { syncCavCertificationRecord, projectCertificationRecordsToCases } from './hr-certification-record.js';

const fail = (status, error) => ({ status, body: { error } });
const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function parseReviewBatch(body = {}) {
  const decision = clean(body.decision, 20);
  const reason = clean(body.reason, 1000);
  const submissionIds = [...new Set((Array.isArray(body.submissionIds) ? body.submissionIds : []).map(Number))]
    .filter(id => Number.isSafeInteger(id) && id > 0);
  if (!submissionIds.length || submissionIds.length > 100) return { error: '請選擇 1 到 100 份文件。' };
  if (!['approved', 'returned'].includes(decision)) return { error: '請選擇核准或退回。' };
  if (decision === 'returned' && !reason) return { error: '批次退回需填寫原因。' };
  return { submissionIds, decision, reason };
}

/**
 * deps（測試注入）：{ ensureTrainingCenterSchema, notifyAfterDocumentReview, refreshWorkerCases }
 * @returns {Promise<{status:number, body:object}>}
 */
export async function reviewBatch(pool, principal, body, actor, deps = {}) {
  if (principal?.role === 'agency' && principal.agency_type !== 'philippines') {
    return fail(403, '此文件審核流程僅開放菲律賓仲介會員。');
  }
  if (!['admin', 'agency'].includes(principal?.role)) return fail(403, '無權審核文件。');
  const parsed = parseReviewBatch(body);
  if (parsed.error) return fail(400, parsed.error);
  const { submissionIds, decision, reason } = parsed;
  const client = await pool.connect();
  const results = [];
  const workers = new Map(); // workerId -> { gateOpened, docsComplete, submissionId }
  try {
    await client.query('BEGIN');
    for (const submissionId of submissionIds) {
      await client.query('SAVEPOINT review_item');
      try {
        const target = await client.query(`SELECT s.id,s.requirement_id,r.worker_id,r.name AS document_name,s.version_number,w.agency_id,
            (SELECT MAX(latest.version_number) FROM hr_document_submissions latest WHERE latest.requirement_id=r.id) AS latest_version
            FROM hr_document_submissions s JOIN hr_worker_documents r ON r.id=s.requirement_id
            JOIN hr_workers w ON w.id=r.worker_id
            WHERE s.id=$1 AND r.status='submitted' FOR UPDATE OF r`, [submissionId]);
        const item = target.rows?.[0];
        if (!item || Number(item.version_number) !== Number(item.latest_version)) {
          await client.query('ROLLBACK TO SAVEPOINT review_item');
          results.push({ submissionId, ok: false, error: '此文件已更新或不在待審狀態。' });
          continue;
        }
        if (principal.role === 'agency' && Number(item.agency_id) !== Number(principal.agency_id)) {
          await client.query('ROLLBACK TO SAVEPOINT review_item');
          results.push({ submissionId, ok: false, error: '無權審核其他仲介的文件。' });
          continue;
        }
        const gateSql = `SELECT NOT ${entryGateClosedSql('w.id')} AS ready FROM hr_workers w WHERE w.id=$1`;
        const docsOpenSql = "SELECT EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=$1 AND d.required AND d.applicable AND d.status<>'approved') AS open";
        const gateBefore = decision === 'approved' ? (await client.query(gateSql, [item.worker_id])).rows[0]?.ready : null;
        const docsOpenBefore = decision === 'approved' ? (await client.query(docsOpenSql, [item.worker_id])).rows[0]?.open : null;
        await client.query('INSERT INTO hr_document_reviews(submission_id,decision,reason,reviewer) VALUES($1,$2,$3,$4)',
          [submissionId, decision, decision === 'returned' ? reason : '', actor]);
        await client.query('UPDATE hr_worker_documents SET status=$2,review_reason=$3,updated_at=NOW() WHERE id=$1',
          [item.requirement_id, decision, decision === 'returned' ? reason : '']);
        if (item.document_name === 'CAV／NC2 TESDA') {
          if (deps.ensureTrainingCenterSchema) await deps.ensureTrainingCenterSchema();
          await syncCavCertificationRecord(client, item.worker_id, decision === 'approved');
          await projectCertificationRecordsToCases(client, item.worker_id);
        }
        const gateOpened = decision === 'approved' && gateBefore === false
          && (await client.query(gateSql, [item.worker_id])).rows[0]?.ready === true;
        const docsComplete = decision === 'approved' && docsOpenBefore === true
          && (await client.query(docsOpenSql, [item.worker_id])).rows[0]?.open === false;
        await client.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
          SELECT id,$2,$3,$4 FROM hr_cases WHERE worker_id=$1`,
          [item.worker_id, actor, decision === 'approved' ? '核准文件' : '退回文件',
            decision === 'returned' ? reason : `文件版本 ${item.version_number}`]);
        await client.query('RELEASE SAVEPOINT review_item');
        const entry = workers.get(Number(item.worker_id)) || { gateOpened: false, docsComplete: false, submissionId };
        entry.gateOpened = entry.gateOpened || gateOpened;
        entry.docsComplete = entry.docsComplete || docsComplete;
        workers.set(Number(item.worker_id), entry);
        results.push({ submissionId, ok: true, workerId: Number(item.worker_id) });
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT review_item').catch(() => {});
        results.push({ submissionId, ok: false, error: '審核失敗，請重新整理後再試。' });
        console.error('hr_review_batch_item_failed', submissionId, error?.code || error?.name || 'Error');
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  // 交易完成後：每位工作者一則審核摘要＋一次階段重算（不再逐份）。
  for (const [workerId, entry] of workers) {
    if (deps.notifyAfterDocumentReview) {
      deps.notifyAfterDocumentReview({ workerId, submissionId: entry.submissionId, actor, gateOpened: entry.gateOpened, docsComplete: entry.docsComplete })
        .catch(error => console.error('hr_document_review_notice_failed', String(error?.message || error).slice(0, 120)));
    }
    if (deps.refreshWorkerCases) await deps.refreshWorkerCases(workerId).catch(() => {});
  }
  const done = results.filter(row => row.ok).length;
  return { status: 200, body: { ok: true, done, failed: results.length - done, results } };
}

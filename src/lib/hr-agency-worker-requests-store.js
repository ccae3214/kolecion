import { insertWorkerDocuments } from '@/lib/hr-requirements';
import { normalizePersonName } from '@/lib/person-name';
import { publicWorkerRequest } from '@/lib/hr-agency-worker-requests';

// 這間菲律賓仲介底下、等待審核的新進工作者（註冊時選了這間仲介、還沒有會員類型）。
export async function listPendingWorkerRequests(db, agencyId) {
  const result = await db.query(`SELECT id,display_name,email,line_user_id,created_at FROM hr_members
    WHERE role IS NULL AND requested_role='worker' AND requested_agency_id=$1 AND active=TRUE AND deleted_at IS NULL
    ORDER BY created_at,id LIMIT 200`, [agencyId]);
  return result.rows.map(publicWorkerRequest);
}

export async function countPendingWorkerRequests(db, agencyId) {
  const result = await db.query(`SELECT count(*)::int AS total FROM hr_members
    WHERE role IS NULL AND requested_role='worker' AND requested_agency_id=$1 AND active=TRUE AND deleted_at IS NULL`, [agencyId]);
  return Number(result.rows[0]?.total || 0);
}

// 鎖住這筆申請並確認它真的是「選了我這間仲介的新進工作者」；不是就回傳 null（對外一律說找不到，不透露別間仲介的申請）。
async function lockOwnRequest(client, memberId, agencyId) {
  const found = await client.query(`SELECT id,display_name,email,line_user_id,last_worker_id FROM hr_members
    WHERE id=$1 AND role IS NULL AND requested_role='worker' AND requested_agency_id=$2 AND active=TRUE AND deleted_at IS NULL FOR UPDATE`, [memberId, agencyId]);
  return found.rows[0] || null;
}

// 核准：建立（或重用）工作者資料與必要文件清單，會員變成「工作者」並綁定這間仲介。
// 做法與系統管理者在會員管理核准工作者完全相同，只是審核人改成申請人選的那間仲介。
export async function approveWorkerRequest(pool, { memberId, agencyId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const agency = await client.query("SELECT id,name,agency_type FROM hr_agencies WHERE id=$1 AND active=TRUE AND agency_type='philippines' FOR SHARE", [agencyId]);
    if (!agency.rowCount) { await client.query('ROLLBACK'); return { error: 'agency_inactive' }; }
    const current = await lockOwnRequest(client, memberId, agencyId);
    if (!current) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
    let workerId = null;
    if (current.last_worker_id) {
      const reused = await client.query("UPDATE hr_workers SET agency_id=$2,status='active',updated_at=NOW() WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM hr_members o WHERE o.worker_id=hr_workers.id AND o.id<>$3) RETURNING id", [current.last_worker_id, agencyId, memberId]);
      workerId = reused.rows[0]?.id || null;
    }
    if (!workerId) {
      const created = await client.query('INSERT INTO hr_workers(name,nationality,agency_id) VALUES($1,$2,$3) RETURNING id', [normalizePersonName(String(current.display_name || '').trim().slice(0, 160)) || '會員工作者', '菲律賓', agencyId]);
      workerId = created.rows[0].id;
    }
    await insertWorkerDocuments(client, workerId, {});
    await client.query(`UPDATE hr_members SET role='worker',admin_scope='none',requested_role=NULL,requested_agency_id=NULL,worker_id=$2,employer_id=NULL,agency_id=NULL,
      last_worker_id=$2,active=TRUE,updated_at=NOW() WHERE id=$1`, [memberId, workerId]);
    await client.query('COMMIT');
    return { member: current, workerId: Number(workerId), agency: agency.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

// 退回：和系統管理者刪除「尚未審核的申請人」相同，申請人帳號直接移除（可以重新註冊），並通知對方未通過。
export async function rejectWorkerRequest(pool, { memberId, agencyId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await lockOwnRequest(client, memberId, agencyId);
    if (!current) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
    await client.query('UPDATE hr_job_order_candidates SET proposed_by=NULL WHERE proposed_by=$1', [memberId]);
    await client.query('DELETE FROM hr_members WHERE id=$1', [memberId]);
    await client.query('COMMIT');
    return { member: current };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

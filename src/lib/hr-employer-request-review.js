// 台灣仲介審核「自己仲介的新雇主」：雇主登入後申請成為雇主並選了所屬台灣仲介，
// 該仲介的人員可以直接核准或拒絕，不必等系統管理者。
export const EMPLOYER_REQUEST_DECISIONS = new Set(['approve', 'reject']);

export function canReviewEmployerRequests(principal) {
  return principal?.role === 'agency' && principal.agency_type === 'taiwan' && Number(principal.agency_id) > 0;
}

// 只列出「申請成為雇主、所屬仲介是這間仲介、還沒審核」的帳號；不含 LINE ID 等多餘欄位。
export function pendingEmployerRequests(members, agencyId) {
  return (members || [])
    .filter(m => !m.role && !m.deleted_at && m.active !== false && m.requested_role === 'employer' && Number(m.requested_agency_id) === Number(agencyId))
    .map(m => ({ id: m.id, display_name: m.display_name, email: m.email || null, created_at: m.created_at || null }));
}

const fail = (status, error) => ({ status, body: { error } });

// 回傳 { status, body, approved?, rejected?, member? }；通知由呼叫端在交易之後送出。
export async function reviewEmployerRequest(pool, { memberId, agencyId, decision }) {
  if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail(400, '會員編號不正確。');
  if (!EMPLOYER_REQUEST_DECISIONS.has(decision)) return fail(400, '審核結果不正確。');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT id,email,line_user_id,display_name,last_employer_id FROM hr_members
        WHERE id=$1 AND role IS NULL AND requested_role='employer' AND requested_agency_id=$2 AND deleted_at IS NULL FOR UPDATE`, [memberId, agencyId]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return fail(404, '找不到這筆待審核的雇主申請，可能已被處理，或不是申請加入貴仲介。'); }
    const current = found.rows[0];
    if (decision === 'reject') {
      await client.query('DELETE FROM hr_members WHERE id=$1', [memberId]);
      await client.query('COMMIT');
      return { status: 200, body: { ok: true, decision }, rejected: current };
    }
    const agency = await client.query("SELECT id,name,agency_type FROM hr_agencies WHERE id=$1 AND active=TRUE AND agency_type='taiwan' FOR SHARE", [agencyId]);
    if (!agency.rowCount) { await client.query('ROLLBACK'); return fail(400, '找不到啟用中的台灣仲介。'); }
    let employerId = null;
    if (current.last_employer_id) {
      const reused = await client.query(
        "UPDATE hr_employers SET agency_id=$2,status='active',updated_at=NOW() WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM hr_members o WHERE o.employer_id=hr_employers.id AND o.id<>$3) RETURNING id",
        [current.last_employer_id, agencyId, memberId]);
      employerId = reused.rows[0]?.id || null;
    }
    if (!employerId) {
      const name = String(current.display_name || '').trim().slice(0, 160) || '會員雇主';
      const created = await client.query('INSERT INTO hr_employers(name,contact_name,agency_id) VALUES($1,$1,$2) RETURNING id', [name, agencyId]);
      employerId = created.rows[0].id;
    }
    const assigned = await client.query(
      `UPDATE hr_members SET role='employer',admin_scope='none',requested_role=NULL,requested_agency_id=NULL,
         worker_id=NULL,employer_id=$2,agency_id=NULL,active=TRUE,updated_at=NOW()
       WHERE id=$1 RETURNING id,email,display_name,role,employer_id,active`, [memberId, employerId]);
    await client.query('COMMIT');
    return { status: 200, body: assigned.rows[0], approved: current, agency: agency.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

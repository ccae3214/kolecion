// 雇主（或代雇主操作的管理者、台灣仲介）取消需求單、撤回人選。
//   取消需求單：整張需求單結束（status = cancelled），保留歷史；已經有錄用（建立案件）的需求單不能取消，
//     要先請系統管理者撤銷錄用。
//   撤回人選：在還沒錄用之前，把挑選的人選退出面試流程。沿用既有的 rejected 狀態並加上標記
//     （不改資料表），畫面顯示「雇主已撤回」而不是「未錄用」。
// 誰能操作：雇主本人、系統管理者、雇主所屬台灣仲介（canActOnOrder）。
import { canActOnOrder, ORDER_ASSIST_FORBIDDEN, pickActorPrefix } from './hr-order-assist.js';
import { queueAgencySystemPush } from './hr-chat-system-push.js';

export const EMPLOYER_WITHDRAWAL_MARKER = '\n[employer-withdrawal] ';

export const isEmployerWithdrawn = candidate => candidate?.status === 'rejected' && String(candidate.notes || '').includes(EMPLOYER_WITHDRAWAL_MARKER);

export const RETRACT_ERRORS = {
  badOrder: '需求單資料不正確。',
  badCandidate: '人選資料不正確。',
  orderNotFound: '找不到此需求單。',
  candidateNotFound: '找不到此工作需求的人選。',
  orderClosed: '此需求單已額滿或已取消，無法取消。',
  hired: '這張需求單已有錄用的工作者與申辦案件，無法直接取消。請聯絡系統管理者先撤銷錄用。',
  withdrawClosed: '此需求單已額滿或已取消，無法撤回人選。',
  notWithdrawable: '只能撤回還沒錄用的人選（待面試或已安排面試）。',
  forbidden: ORDER_ASSIST_FORBIDDEN,
};

// 需求單是否還能取消：進行中、而且還沒有錄用（錄用會建立案件）的人選。
export function canCancelOrder(order, candidates = []) {
  if (order?.status !== 'open') return false;
  return !candidates.some(row => Number(row.job_order_id) === Number(order.id) && (row.status === 'passed' || row.case_id));
}

// 人選是否還能撤回：待面試或已安排面試、還沒有案件、不是已經撤回。
export function canWithdrawCandidate(candidate) {
  return ['proposed', 'scheduled'].includes(candidate?.status) && !candidate.case_id;
}

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;
const fail = (status, error) => ({ status, body: { error } });

// 通知這張需求單的台灣仲介與相關菲律賓仲介（跟「挑選工作者」同一套聊天室通知）。
async function notifyAgencies(client, agencyIds, principal, message, withActorPrefix = true) {
  const body = (withActorPrefix ? pickActorPrefix(principal.role) : '') + message;
  const rooms = [];
  for (const agencyId of [...new Set(agencyIds.map(Number).filter(Boolean))]) {
    const room = await client.query(`INSERT INTO hr_chat_rooms(room_type,agency_id) VALUES('agency',$1)
      ON CONFLICT(agency_id) WHERE room_type='agency' DO UPDATE SET agency_id=EXCLUDED.agency_id RETURNING id`, [agencyId]);
    await client.query(`INSERT INTO hr_chat_messages(room_id,member_id,sender_name,sender_role,body) VALUES($1,$2,$3,$4,$5)`,
      [room.rows[0].id, principal.id || null, principal.name || '雇主', principal.role, body]);
    rooms.push({ roomId: room.rows[0].id, agencyId });
  }
  return { rooms, body };
}

// 聊天系統訊息走推播（第 7 項）：交易提交後才推，失敗不影響操作。
function pushSystemRooms(principal, { rooms, body }) {
  queueAgencySystemPush(rooms, { senderMemberId: principal.id || null, senderName: principal.name || '雇主', body });
}

// 工人是否已確定到台灣：案件或工作者層級的實際入境（actual_entry）已登錄完成日。
export const caseArrivedSql = alias => `(EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=${alias}.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
  OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=${alias}.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`;

// 管理者把需求單改成已取消時，連動處理這張需求單錄用建立的案件（保留資料，不刪除）：
// 只有確定工人已到台灣的才結案；還沒入境的已錄用案件維持已錄用（狀態不動），只在備註標示需求單已取消。
// 雇主/仲介取消走 cancelOrder，有錄用會被擋下，所以只有管理者路徑會走到這裡。
export async function closeCasesForCancelledOrder(client, orderId) {
  const linked = `SELECT c.case_id FROM hr_job_order_candidates c
      JOIN hr_job_order_routes r ON r.id=c.route_id
      JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
      WHERE oa.job_order_id=$1 AND c.case_id IS NOT NULL`;
  const closed = await client.query(`UPDATE hr_cases SET status='closed',closed_at=COALESCE(closed_at,NOW()),updated_at=NOW(),
      notes=CASE WHEN notes='' THEN $2 ELSE notes||E'\n'||$2 END
    WHERE status<>'closed' AND id IN (${linked}) AND ${caseArrivedSql('hr_cases')}
    RETURNING id`, [orderId, `需求單 #${orderId} 已取消，工人已入境台灣，案件自動結案。`]);
  await client.query(`UPDATE hr_cases SET updated_at=NOW(),
      notes=CASE WHEN notes='' THEN $2 ELSE notes||E'\n'||$2 END
    WHERE status<>'closed' AND id IN (${linked}) AND NOT ${caseArrivedSql('hr_cases')}
      AND position($2 IN notes)=0`,
    [orderId, `需求單 #${orderId} 已取消，工人尚未入境，案件維持已錄用。`]);
  return closed.rows.map(row => row.id);
}

export async function cancelOrder(pool, principal, body) {
  const orderId = body?.orderId;
  if (!validId(orderId)) return fail(400, RETRACT_ERRORS.badOrder);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT o.id,o.status,o.job_type,o.employer_id,e.agency_id AS employer_agency_id,e.name AS employer_name
      FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 FOR UPDATE OF o`, [orderId]);
    const order = found.rows[0];
    if (!order) { await client.query('ROLLBACK'); return fail(404, RETRACT_ERRORS.orderNotFound); }
    if (!canActOnOrder(principal, { employerId: order.employer_id, employerAgencyId: order.employer_agency_id })) { await client.query('ROLLBACK'); return fail(403, RETRACT_ERRORS.forbidden); }
    // 額滿（filled）代表已經有錄用，請管理者先撤銷錄用。
    if (order.status === 'filled') { await client.query('ROLLBACK'); return fail(409, RETRACT_ERRORS.hired); }
    if (order.status !== 'open') { await client.query('ROLLBACK'); return fail(409, RETRACT_ERRORS.orderClosed); }
    const hired = await client.query(`SELECT 1 FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
      JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1 AND (c.status='passed' OR c.case_id IS NOT NULL) LIMIT 1`, [orderId]);
    if (hired.rowCount) { await client.query('ROLLBACK'); return fail(409, RETRACT_ERRORS.hired); }
    const updated = await client.query("UPDATE hr_job_orders SET status='cancelled',updated_at=NOW() WHERE id=$1 RETURNING *", [orderId]);
    const agencies = await client.query(`SELECT oa.taiwan_agency_id AS id FROM hr_job_order_agencies oa WHERE oa.job_order_id=$1
      UNION SELECT w.agency_id FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
        JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_workers w ON w.id=c.worker_id WHERE oa.job_order_id=$1`, [orderId]);
    const systemNotice = await notifyAgencies(client, agencies.rows.map(row => row.id).concat(order.employer_agency_id), principal,
      `雇主 ${order.employer_name} 已取消需求單 #${order.id}（${order.job_type}）。`);
    await client.query('COMMIT');
    pushSystemRooms(principal, systemNotice);
    return { status: 200, body: updated.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function withdrawCandidate(pool, principal, body) {
  const candidateId = body?.candidateId;
  if (!validId(candidateId)) return fail(400, RETRACT_ERRORS.badCandidate);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT c.*,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,o.status AS order_status,e.agency_id AS employer_agency_id,
        e.name AS employer_name,w.name AS worker_name,w.agency_id AS worker_agency_id
      FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
      JOIN hr_job_orders o ON o.id=oa.job_order_id JOIN hr_employers e ON e.id=o.employer_id JOIN hr_workers w ON w.id=c.worker_id
      WHERE c.id=$1 FOR UPDATE OF c,o`, [candidateId]);
    const item = found.rows[0];
    if (!item || !canActOnOrder(principal, { employerId: item.employer_id, employerAgencyId: item.employer_agency_id, taiwanAgencyId: item.taiwan_agency_id })) {
      await client.query('ROLLBACK'); return fail(404, RETRACT_ERRORS.candidateNotFound);
    }
    if (item.order_status !== 'open') { await client.query('ROLLBACK'); return fail(409, RETRACT_ERRORS.withdrawClosed); }
    if (!canWithdrawCandidate(item)) { await client.query('ROLLBACK'); return fail(409, RETRACT_ERRORS.notWithdrawable); }
    const updated = await client.query(`UPDATE hr_job_order_candidates SET status='rejected',interview_at=NULL,notes=COALESCE(notes,'')||$2,updated_at=NOW()
      WHERE id=$1 RETURNING *`, [candidateId, `${EMPLOYER_WITHDRAWAL_MARKER}${new Date().toISOString().slice(0, 10)}`]);
    // 系統管理者用自己的名義撤回；雇主或台灣仲介撤回則照原本寫「雇主已撤回」。
    const byAdmin = principal.role === 'admin';
    const systemNotice = await notifyAgencies(client, [item.taiwan_agency_id, item.worker_agency_id], principal,
      byAdmin ? `系統管理者已撤回需求單 #${item.job_order_id} 的人選 ${item.worker_name}（雇主 ${item.employer_name}）。` : `雇主 ${item.employer_name} 已撤回需求單 #${item.job_order_id} 的人選 ${item.worker_name}。`, !byAdmin);
    await client.query('COMMIT');
    pushSystemRooms(principal, systemNotice);
    return { status: 200, body: updated.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

// 菲律賓仲介「指定工作者」（type:'job-order-candidate'）的後端邏輯（第四輪第 2、5 項）：
// 菲律賓仲介本人，或系統管理員代入菲律賓工作區（body.agencyId 指定代哪間菲律賓仲介）都能指定；
// 指定對象仍必須是該菲律賓仲介所屬、工作意向相符、已相互認證，且沒有「進行中」案件的工作者
// （只有已結案案件的回鍋工作者可以再被指定）。query 注入方便測試；回傳 { status, body }。
import { WITHDRAWAL_MARKER } from './hr-candidate-withdrawal.js';
import { jobTypeMatchSql } from './hr-job-type-match.js';
import { canPickMore, ORDER_CAPACITY_ERRORS } from './hr-order-capacity.js';

const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fail = (status, error) => ({ status, body: { error } });

export function canRecommendCandidate(principal) {
  return principal?.role === 'admin'
    || (principal?.role === 'agency' && principal.agency_type === 'philippines');
}

// 指定歸屬的菲律賓仲介：仲介本人用自己的機構；管理員代入必須在 body.agencyId 明確指定
// （操作紀錄也靠這個欄位標明代辦機構），不能省略或靠 route 猜。
export function recommendCandidateAgencyId(principal, body) {
  if (principal?.role === 'agency' && principal.agency_type === 'philippines') {
    return validId(principal.agency_id) ? Number(principal.agency_id) : null;
  }
  if (principal?.role === 'admin') {
    return validId(body?.agencyId) ? Number(body.agencyId) : null;
  }
  return null;
}

export async function recommendCandidate(query, principal, body, { queueEventNotice } = {}) {
  if (!canRecommendCandidate(principal)) return fail(403, '只有菲律賓仲介或系統管理員可以指定工作者。');
  const routeId = Number(body?.routeId), workerId = Number(body?.workerId);
  const agencyId = recommendCandidateAgencyId(principal, body);
  if (String(body?.notes || '').includes(WITHDRAWAL_MARKER.trim())) return fail(400, '指定說明包含保留的系統標記。');
  if (!validId(routeId) || !validId(workerId)) return fail(400, '請選擇工作需求與所屬工作者。');
  if (!agencyId) return fail(400, '請先選擇要代辦的菲律賓仲介機構。');
  const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 2000) : '';
  // 挑選／指定看已錄用人數（第四輪第 11 項）：額滿不再指定；同時取通知所需資料（第 7 項）。
  const capacity = (await query(`SELECT o.status,o.headcount,o.id AS order_id,o.employer_id,oa.taiwan_agency_id,w.name AS worker_name,
      (SELECT count(*)::int FROM hr_job_order_candidates c2 JOIN hr_job_order_routes r2 ON r2.id=c2.route_id
        JOIN hr_job_order_agencies oa2 ON oa2.id=r2.order_agency_id WHERE oa2.job_order_id=o.id AND c2.status='passed') AS hired_count
    FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
    JOIN hr_job_orders o ON o.id=oa.job_order_id JOIN hr_workers w ON w.id=$2 WHERE r.id=$1`, [routeId, workerId]))?.[0];
  if (capacity && !canPickMore({ status: capacity.status, headcount: capacity.headcount, hiredCount: capacity.hired_count })) {
    return fail(409, ORDER_CAPACITY_ERRORS.noSlots);
  }
  const result = await query(`INSERT INTO hr_job_order_candidates(route_id,worker_id,notes,proposed_by) SELECT r.id,w.id,$3,$5 FROM hr_job_order_routes r JOIN hr_workers w ON w.id=$2 JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_job_orders o ON o.id=oa.job_order_id WHERE r.id=$1 AND r.philippines_agency_id=$4 AND w.agency_id=$4 AND o.status='open' AND w.status='active' AND ${jobTypeMatchSql('w.job_preference','o.job_type')} AND EXISTS(SELECT 1 FROM hr_agency_certifications ac WHERE ac.taiwan_agency_id=oa.taiwan_agency_id AND ac.philippines_agency_id=r.philippines_agency_id AND ac.status='certified') AND NOT EXISTS(SELECT 1 FROM hr_cases c WHERE c.worker_id=w.id AND c.status<>'closed') ON CONFLICT(route_id,worker_id) DO UPDATE SET notes=EXCLUDED.notes,status='proposed',interview_at=NULL,proposed_by=CASE WHEN hr_job_order_candidates.status='rejected' THEN EXCLUDED.proposed_by ELSE hr_job_order_candidates.proposed_by END,updated_at=NOW() WHERE (hr_job_order_candidates.status='proposed' AND hr_job_order_candidates.interview_at IS NULL AND hr_job_order_candidates.case_id IS NULL) OR (hr_job_order_candidates.status='rejected' AND hr_job_order_candidates.case_id IS NULL AND position($6 IN COALESCE(hr_job_order_candidates.notes,''))>0) RETURNING *`,
    [routeId, workerId, notes, agencyId, principal.id || null, WITHDRAWAL_MARKER]);
  if (!result?.length) {
    return fail(403, '只能指定所屬菲律賓仲介、工作意向與需求單職類相符（家庭看護與家庭幫傭可互挑）、沒有進行中案件，且已與該台灣仲介完成相互認證的工作者。');
  }
  if (capacity && queueEventNotice) queueEventNotice('candidate_designated', { employerId: capacity.employer_id, twAgencyId: capacity.taiwan_agency_id,
    excludeMemberId: principal.id || null, ref: `candidate:${result[0].id}:designated`,
    detail: { orderId: capacity.order_id, who: capacity.worker_name } });
  return { status: 201, body: result[0] };
}

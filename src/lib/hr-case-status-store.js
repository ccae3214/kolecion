// 案件狀態下拉（type:'case-status'）的後端邏輯（第四輪第 2 項）：
// 管理員代入仲介工作區與台灣仲介成員端共用，只改狀態（不動備註／預計日期／負責業務）。
// query 注入方便測試；回傳 { status, body }，路由層負責活動紀錄與階段重算。
import { caseTaiwanAgencySql } from './hr-case-agency.js';

export const CASE_STATUS_VALUES = new Set(['open', 'on_hold', 'closed']);

const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fail = (status, error) => ({ status, body: { error } });

// body: { id, status, agencyId? }。agencyId 是管理員代入時指定「代哪間仲介」，
// 必須與案件相關（工人所屬菲律賓仲介或案件負責台灣仲介），操作紀錄才會正確標明代辦機構；
// 仲介本人送 agencyId 時只能是自己機構，不能靠這個參數切換機構。
export async function updateCaseStatus(query, principal, body) {
  const isAdmin = principal?.role === 'admin';
  const isTaiwanAgency = principal?.role === 'agency' && principal.agency_type === 'taiwan';
  if (!isAdmin && !isTaiwanAgency) return fail(403, '案件狀態由台灣仲介或管理者管理。');
  const id = Number(body?.id);
  const status = String(body?.status || '').trim();
  if (!validId(id)) return fail(400, '資料編號不正確。');
  if (!CASE_STATUS_VALUES.has(status)) return fail(400, '案件狀態不正確。');
  const agencyId = body?.agencyId == null || body.agencyId === '' ? null : Number(body.agencyId);
  if (agencyId !== null && !validId(agencyId)) return fail(400, '仲介機構資料不正確。');
  if (!isAdmin && agencyId !== null && agencyId !== Number(principal.agency_id)) {
    return fail(403, '只能操作自己機構的案件。');
  }
  const rows = await query(`SELECT c.id,c.status,w.agency_id AS worker_agency_id,
      ${caseTaiwanAgencySql()} AS case_taiwan_agency_id,
      (EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
        OR EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)) AS arrived
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
    WHERE c.id=$1`, [id]);
  const found = rows?.[0];
  if (!found) return fail(404, '找不到案件。');
  if (isTaiwanAgency && Number(found.case_taiwan_agency_id) !== Number(principal.agency_id)) {
    return fail(404, '找不到案件。');
  }
  if (isAdmin && agencyId !== null
    && agencyId !== Number(found.worker_agency_id)
    && agencyId !== Number(found.case_taiwan_agency_id)) {
    return fail(403, '代入的仲介與此案件無關，請確認選擇的機構。');
  }
  // 結案只能在確定工人已到台灣（實際入境已登錄）之後；未入境的已錄用案件不能結案。
  if (status === 'closed' && !found.arrived) {
    return fail(409, '工人尚未入境台灣，不能結案；已錄用案件請先登錄實際入境日期。');
  }
  // closed_at 是文件下載寬限期的起點（見 hr-document-access.js）；重開就清除，再結案重新起算。
  await query(`UPDATE hr_cases SET status=$2,
      closed_at=CASE WHEN $2='closed' THEN COALESCE(closed_at,NOW()) ELSE NULL END,
      updated_at=NOW() WHERE id=$1`, [id, status]);
  return { status: 200, body: { ok: true, id, caseStatus: status } };
}

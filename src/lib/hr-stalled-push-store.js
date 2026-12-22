// 停滯推播（第四輪第 10 項）：需求單／案件超過門檻天數無進度時，
// 主動推播給負責仲介（台仲＋菲仲），同一項目冷卻 7 天不重推（notifyEvent 節流）。
// 由到期提醒排程順帶執行（hr-expiry-reminders-store），失敗只記 log。
import { query } from './db.js';
import { STALLED_PUSH_MIN_DAYS } from './hr-batch-ops.js';
import { notifyEvent } from './hr-member-notices.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';

export async function sendStalledPushes({ run = query, notify = notifyEvent, limit = 100 } = {}) {
  let sent = 0;
  // 停滯需求單：open 且最後動靜（需求單／人選更新）超過門檻。
  const orders = await run(`SELECT o.id, o.job_type, e.name AS employer_name, e.agency_id AS tw_agency_id,
      GREATEST(o.updated_at, COALESCE((SELECT MAX(c.updated_at) FROM hr_job_order_candidates c
        JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        WHERE oa.job_order_id=o.id), o.updated_at)) AS last_activity
    FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id
    WHERE o.status='open' ORDER BY o.updated_at LIMIT $1`, [limit]);
  for (const order of orders || []) {
    const days = Math.floor((Date.now() - Date.parse(order.last_activity)) / 86400000);
    if (!Number.isFinite(days) || days < STALLED_PUSH_MIN_DAYS) continue;
    sent += await notify('stalled', {
      twAgencyId: order.tw_agency_id, ref: `order:${order.id}`,
      detail: { title: `需求單 #${order.id}（${order.employer_name}，${order.job_type}）`, days },
    }, { run });
  }
  // 停滯案件：open 且案件／步驟最後更新超過門檻。
  const cases = await run(`SELECT c.id, c.case_number, w.name AS worker_name, w.agency_id AS ph_agency_id,
      e.name AS employer_name, ${caseTaiwanAgencySql()} AS tw_agency_id,
      GREATEST(c.updated_at, COALESCE((SELECT MAX(s.updated_at) FROM hr_application_steps s WHERE s.case_id=c.id), c.updated_at)) AS last_activity
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
    WHERE c.status='open' ORDER BY c.updated_at LIMIT $1`, [limit]);
  for (const item of cases || []) {
    const days = Math.floor((Date.now() - Date.parse(item.last_activity)) / 86400000);
    if (!Number.isFinite(days) || days < STALLED_PUSH_MIN_DAYS) continue;
    sent += await notify('stalled', {
      twAgencyId: item.tw_agency_id, phAgencyId: item.ph_agency_id, ref: `case:${item.id}`,
      detail: { title: `案件 ${item.case_number}（${item.worker_name}／${item.employer_name}）`, days },
    }, { run });
  }
  return { sent };
}

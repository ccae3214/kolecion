// 在台工作者管理的資料庫操作。規則與純函式在 hr-placement.js。
// 每個操作回傳 { status, body }；錯誤是 { error, code }，畫面依 code 顯示對應語言。
// 不 import '@/…'，db 由呼叫端傳入（查詢要有 query(sql, params)，寫入要有 connect()），所以 node:test 可直接測試。
import { migrateOnce } from './migrate-once.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';
import { POST_ARRIVAL_STEP_KEYS } from './hr-post-arrival.js';
import {
  NOTICE_REQUIRED, PLACEMENT_ERRORS, buildPlacementView, canAccessAgency, normalizeEndInput, normalizeNoticeInput, normalizePermitInput,
  normalizeReopenInput, placementActor, sortPlacements, summarizePlacements,
} from './hr-placement.js';

const fail = (status, code) => ({ status, body: { error: PLACEMENT_ERRORS[code] || code, code } });

export function ensurePlacementSchema(db) { return migrateOnce('placements', () => migratePlacementSchema(db)); }

async function migratePlacementSchema(db) {
  // 每個案件最多一筆在台紀錄（沒有紀錄＝在職、還沒設定任何資料）。案件刪除時一併刪除（這是作業紀錄，法定留存另有 hr_agency_records）。
  await db.query(`CREATE TABLE IF NOT EXISTS hr_placements (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL UNIQUE REFERENCES hr_cases(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','transferred','terminated','absconded','completed')),
    permit_end_on DATE,
    renewal_status TEXT NOT NULL DEFAULT 'pending' CHECK(renewal_status IN ('pending','filed','approved','declined')),
    ended_on DATE,
    end_note TEXT NOT NULL DEFAULT '',
    notice_sent_on DATE,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT hr_placements_end_consistent CHECK((status='active' AND ended_on IS NULL AND notice_sent_on IS NULL) OR (status<>'active' AND ended_on IS NOT NULL))
  )`);
}

// 工作者目前是否已入境：工作者層級或任一案件層級的「實際入境」有日期即可（與 workerHasArrived 一致）。
const ARRIVED_SQL = `(EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
  OR EXISTS(SELECT 1 FROM hr_application_steps s JOIN hr_cases c2 ON c2.id=s.case_id WHERE c2.worker_id=c.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))`;

// 名單：已入境的案件（或已有在台紀錄的案件）。已結案的案件只有在它是該工作者最新一筆案件、或已有在台紀錄時才列入，
// 這樣換雇主前的舊案件不會重複出現，案件結案後仍在台灣的工作者也不會消失。台灣仲介只看自己機構負責的案件；管理者看全部。
// 進度日期取「工作者層級與案件層級誰較新就用誰」，與到期提醒、工作者進度頁一致。
export async function listPlacements(db, principal, today, requestedAgencyId = null) {
  const actor = placementActor(principal, requestedAgencyId);
  if (!actor) return fail(403, 'forbidden');
  const result = await db.query(`WITH mine AS (
      SELECT * FROM (
        SELECT c.id AS case_id,c.case_number,c.status AS case_status,c.worker_id,w.name AS worker_name,w.nationality,e.name AS employer_name,
          ${caseTaiwanAgencySql('c', 'e')} AS agency_id
        FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id JOIN hr_workers w ON w.id=c.worker_id) x
      WHERE x.agency_id IS NOT NULL AND ($1::bigint IS NULL OR x.agency_id=$1)
    ), s AS (
      SELECT worker_id,step_key,completed_on,updated_at FROM hr_worker_progress_steps WHERE step_key=ANY($2::text[]) AND worker_id IN (SELECT worker_id FROM mine)
      UNION ALL
      SELECT c.worker_id,a.step_key,a.completed_on,a.updated_at FROM hr_application_steps a JOIN hr_cases c ON c.id=a.case_id
        WHERE a.step_key=ANY($2::text[]) AND c.worker_id IN (SELECT worker_id FROM mine)
    ), latest AS (
      SELECT DISTINCT ON (worker_id,step_key) worker_id,step_key,completed_on FROM s ORDER BY worker_id,step_key,updated_at DESC
    ), dates AS (
      SELECT worker_id,jsonb_object_agg(step_key,to_char(completed_on,'YYYY-MM-DD')) FILTER (WHERE completed_on IS NOT NULL) AS step_dates FROM latest GROUP BY worker_id
    )
    SELECT m.case_id,m.case_number,m.case_status,m.worker_id,m.worker_name,m.nationality,m.employer_name,m.agency_id,d.step_dates,
      (SELECT h.medical_status FROM hr_worker_health_training h WHERE h.worker_id=m.worker_id) AS medical_status,
      p.status AS placement_status,to_char(p.permit_end_on,'YYYY-MM-DD') AS permit_end_on,p.renewal_status,to_char(p.ended_on,'YYYY-MM-DD') AS ended_on,
      p.end_note,to_char(p.notice_sent_on,'YYYY-MM-DD') AS notice_sent_on,p.updated_by,p.updated_at
    FROM mine m LEFT JOIN dates d ON d.worker_id=m.worker_id LEFT JOIN hr_placements p ON p.case_id=m.case_id
    WHERE p.id IS NOT NULL OR (d.step_dates ? 'actual_entry'
      AND (m.case_status<>'closed' OR m.case_id=(SELECT MAX(c3.id) FROM hr_cases c3 WHERE c3.worker_id=m.worker_id)))
    ORDER BY m.case_id DESC LIMIT 500`, [actor.agencyId, POST_ARRIVAL_STEP_KEYS]);
  const views = sortPlacements((result.rows || []).map(row => buildPlacementView(row, today)));
  return { status: 200, body: { placements: views, summary: summarizePlacements(views), canManage: true } };
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query(result.error || (result.status && result.status >= 400) ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// 鎖定案件並確認操作者能動這個機構的資料；回傳案件、是否已入境，以及目前的在台紀錄（可能沒有）。
async function lockCase(client, actor, caseId) {
  const found = await client.query(`SELECT c.id,c.case_number,w.name AS worker_name,e.name AS employer_name,${caseTaiwanAgencySql('c', 'e')} AS agency_id,
      ${ARRIVED_SQL} AS arrived
      FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1 FOR UPDATE OF c`, [caseId]);
  const caseRow = found.rows?.[0];
  if (!caseRow) return { error: fail(404, 'case_not_found') };
  if (!caseRow.agency_id) return { error: fail(409, 'no_agency') };
  if (!canAccessAgency(actor, caseRow.agency_id)) return { error: fail(404, 'case_not_found') };
  const placed = await client.query(`SELECT id,status,to_char(ended_on,'YYYY-MM-DD') AS ended_on,to_char(notice_sent_on,'YYYY-MM-DD') AS notice_sent_on
      FROM hr_placements WHERE case_id=$1 FOR UPDATE`, [caseId]);
  const label = [caseRow.case_number, caseRow.worker_name, caseRow.employer_name].filter(Boolean).join(' · ');
  return { caseRow, label, arrived: Boolean(caseRow.arrived), placement: placed.rows?.[0] || null };
}

const who = actorName => String(actorName).slice(0, 254);
const base = (locked, extra) => ({ ok: true, case_id: Number(locked.caseRow.id), case_label: locked.label, agency_id: Number(locked.caseRow.agency_id), ...extra });

// 設定聘僱許可到期日與續聘進度（在職者才能改）。
export async function savePermit(pool, principal, body, actorName = '', requestedAgencyId = null) {
  const actor = placementActor(principal, requestedAgencyId);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizePermitInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const locked = await lockCase(client, actor, value.caseId);
    if (locked.error) return locked.error;
    if (!locked.arrived && !locked.placement) return fail(409, 'not_arrived');
    if (locked.placement && locked.placement.status !== 'active') return fail(409, 'ended');
    await client.query(`INSERT INTO hr_placements(case_id,permit_end_on,renewal_status,updated_by) VALUES($1,$2::date,$3,$4)
        ON CONFLICT (case_id) DO UPDATE SET permit_end_on=EXCLUDED.permit_end_on,renewal_status=EXCLUDED.renewal_status,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
    [value.caseId, value.permitEndOn, value.renewalStatus, who(actorName)]);
    return { status: 200, body: base(locked, { permit_end_on: value.permitEndOn, renewal_status: value.renewalStatus }) };
  });
}

// 登記在台聘僱結束（轉換雇主、終止聘僱、失聯、期滿返國）。已結束的要先改回在職才能重新登記。
export async function endPlacement(pool, principal, body, actorName = '', requestedAgencyId = null) {
  const actor = placementActor(principal, requestedAgencyId);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeEndInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const locked = await lockCase(client, actor, value.caseId);
    if (locked.error) return locked.error;
    if (!locked.arrived && !locked.placement) return fail(409, 'not_arrived');
    if (locked.placement && locked.placement.status !== 'active') return fail(409, 'already_ended');
    await client.query(`INSERT INTO hr_placements(case_id,status,ended_on,end_note,updated_by) VALUES($1,$2,$3::date,$4,$5)
        ON CONFLICT (case_id) DO UPDATE SET status=EXCLUDED.status,ended_on=EXCLUDED.ended_on,end_note=EXCLUDED.end_note,notice_sent_on=NULL,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
    [value.caseId, value.status, value.endedOn, value.note, who(actorName)]);
    return { status: 201, body: base(locked, { placement_status: value.status, ended_on: value.endedOn, notice_required: NOTICE_REQUIRED[value.status] }) };
  });
}

// 登記「已書面通報」：只有需要通報的結束原因才能登記；通報日不能早於結束日。
export async function recordNotice(pool, principal, body, actorName = '', requestedAgencyId = null) {
  const actor = placementActor(principal, requestedAgencyId);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeNoticeInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const locked = await lockCase(client, actor, value.caseId);
    if (locked.error) return locked.error;
    const placement = locked.placement;
    if (!placement || placement.status === 'active') return fail(409, 'not_ended');
    if (!NOTICE_REQUIRED[placement.status]) return fail(409, 'notice_not_required');
    if (value.noticeSentOn < placement.ended_on) return fail(400, 'notice_before_end');
    await client.query('UPDATE hr_placements SET notice_sent_on=$2::date,updated_by=$3,updated_at=NOW() WHERE case_id=$1', [value.caseId, value.noticeSentOn, who(actorName)]);
    return { status: 200, body: base(locked, { placement_status: placement.status, notice_sent_on: value.noticeSentOn }) };
  });
}

// 改回在職（登記錯誤時用）：清除結束日與通報日；原因由呼叫端寫進操作紀錄。
export async function reopenPlacement(pool, principal, body, actorName = '', requestedAgencyId = null) {
  const actor = placementActor(principal, requestedAgencyId);
  if (!actor) return fail(403, 'forbidden');
  const parsed = normalizeReopenInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const value = parsed.value;
  return inTransaction(pool, async client => {
    const locked = await lockCase(client, actor, value.caseId);
    if (locked.error) return locked.error;
    const placement = locked.placement;
    if (!placement || placement.status === 'active') return fail(409, 'not_ended');
    await client.query(`UPDATE hr_placements SET status='active',ended_on=NULL,end_note='',notice_sent_on=NULL,updated_by=$2,updated_at=NOW() WHERE case_id=$1`, [value.caseId, who(actorName)]);
    return { status: 200, body: base(locked, { previous_status: placement.status, reason: value.reason }) };
  });
}

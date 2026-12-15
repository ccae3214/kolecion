// 菲律賓仲介的「在台工作者追蹤紀錄」與季度匯出。不 import '@/…'，node:test 可直接測試。
// 匯出格式是內部整理用，不是 DMW 的官方表格。
import { migrateOnce } from './migrate-once.js';

export const FOLLOWUP_TYPES = ['visit', 'call', 'message', 'complaint'];
export const FOLLOWUP_STATUSES = ['ok', 'open', 'resolved'];

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString?.().slice(0, 10) === value;

export function canUseFollowups(principal) {
  return principal?.role === 'agency' && principal.agency_type === 'philippines' && validId(principal.agency_id);
}

// 系統管理員可以代任何一間菲律賓仲介查看與新增追蹤紀錄（要明確指定是哪一間，伺服器會確認它是菲律賓仲介）。
export function canAdminFollowups(principal) {
  return principal?.role === 'admin';
}

export function requestedAgencyId(value) {
  return validId(value) ? Number(value) : null;
}

export function normalizeFollowup(input = {}, today = new Date().toISOString().slice(0, 10)) {
  const date = text(input.contactDate, 10);
  let dateOk = false;
  try { dateOk = validDate(date); } catch { dateOk = false; }
  if (!validId(input.workerId)) return { error: 'worker_required' };
  if (!dateOk || date > today) return { error: 'bad_date' };
  if (!FOLLOWUP_TYPES.includes(input.contactType)) return { error: 'type_invalid' };
  if (!FOLLOWUP_STATUSES.includes(input.status)) return { error: 'status_invalid' };
  const note = text(input.note, 1000);
  if (!note) return { error: 'note_required' };
  return { value: { workerId: Number(input.workerId), contactDate: date, contactType: input.contactType, status: input.status, note } };
}

// '2026-Q4' → { start: '2026-10-01', end: '2027-01-01' }（end 不含）。
export function quarterRange(value) {
  const match = /^(\d{4})-Q([1-4])$/.exec(String(value || ''));
  if (!match) return null;
  const year = Number(match[1]), quarter = Number(match[2]);
  const iso = month => new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return { start: iso((quarter - 1) * 3), end: iso(quarter * 3) };
}

// 防止試算表把儲存格當公式執行。
const cell = value => {
  let out = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`;
  return `"${out.replace(/"/g, '""')}"`;
};

// workers：[{ id, name, arrived_on }]；rows：[{ worker_id, contact_date, contact_type, status, note }]
// 本季沒有任何追蹤紀錄的在台工作者也會列一行，方便看出漏掉誰。
export function quarterlyCsv({ quarter, workers = [], rows = [] }) {
  const range = quarterRange(quarter);
  if (!range) return null;
  const lines = [['Quarter', 'Worker', 'Arrival date', 'Contact date', 'Contact type', 'Status', 'Notes']];
  for (const worker of workers) {
    if (!worker.arrived_on || worker.arrived_on >= range.end) continue;
    const mine = rows.filter(row => Number(row.worker_id) === Number(worker.id) && row.contact_date >= range.start && row.contact_date < range.end);
    if (!mine.length) lines.push([quarter, worker.name, worker.arrived_on, '', '', 'NO CONTACT RECORDED', '']);
    for (const row of mine) lines.push([quarter, worker.name, worker.arrived_on, row.contact_date, row.contact_type, row.status, row.note]);
  }
  return `\uFEFF${lines.map(line => line.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function ensureFollowupSchema(db) {
  return migrateOnce('welfare-followups', async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS hr_welfare_followups (
      id BIGSERIAL PRIMARY KEY,
      agency_id BIGINT NOT NULL REFERENCES hr_agencies(id) ON DELETE CASCADE,
      worker_id BIGINT REFERENCES hr_workers(id) ON DELETE SET NULL,
      worker_name TEXT NOT NULL,
      contact_date DATE NOT NULL,
      contact_type TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query('CREATE INDEX IF NOT EXISTS hr_welfare_followups_agency ON hr_welfare_followups(agency_id, contact_date DESC, id DESC)');
  });
}

export async function listDeployedWorkers(db, agencyId) {
  const result = await db.query(`SELECT w.id, w.name, to_char(s.completed_on,'YYYY-MM-DD') AS arrived_on FROM hr_workers w
    LEFT JOIN hr_worker_progress_steps s ON s.worker_id=w.id AND s.step_key='actual_entry'
    WHERE w.agency_id=$1 ORDER BY w.name, w.id`, [agencyId]);
  return result.rows || [];
}

export async function listFollowups(db, agencyId, range = null) {
  const params = [agencyId];
  let where = 'agency_id=$1';
  if (range) { params.push(range.start, range.end); where += ' AND contact_date>=$2::date AND contact_date<$3::date'; }
  const result = await db.query(`SELECT id, worker_id, worker_name, to_char(contact_date,'YYYY-MM-DD') AS contact_date, contact_type, status, note, created_by
    FROM hr_welfare_followups WHERE ${where} ORDER BY contact_date DESC, id DESC${range ? '' : ' LIMIT 200'}`, params);
  return result.rows || [];
}

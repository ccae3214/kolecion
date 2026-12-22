// 到期提醒的資料層：讀出工人的體檢過期日／核准函發函日、畫面提醒清單、收件匣＋網頁推播／email 備援（含防重複）與背景排程。
// 規則與訊息文字在 hr-expiry-reminders.js（純函式）。
import pool, { query } from '@/lib/db';
import { buildExpiryReminders, expiryMessage, taipeiToday } from '@/lib/hr-expiry-reminders';
import { migrateOnce } from './migrate-once.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';
import { POST_ARRIVAL_KINDS, POST_ARRIVAL_STEP_KEYS, buildPostArrivalReminders, postArrivalMessage } from './hr-post-arrival.js';
import { notifyMembersWeb } from '@/lib/hr-web-notify';
import { recordJobRun } from '@/lib/hr-job-runs-store';
import { sendDueCaseFeeReminders } from './hr-case-fees-store.js';
import { WORKER_POST_ARRIVAL_KINDS } from './hr-worker-home.js';
import { sendStalledPushes } from './hr-stalled-push-store.js';

const STEP_KEYS = [...new Set(['medical', 'medical_expiry', 'contract_issue', ...POST_ARRIVAL_STEP_KEYS])];

// 每位工人這些進度項目「最新」的一筆（工作者層級與案件層級誰較新就用誰，與工作者進度頁一致）。
export async function loadExpiryInputs(run = query, workerIds = null) {
  return run(`WITH s AS (
      SELECT worker_id, step_key, completed_on, updated_at FROM hr_worker_progress_steps WHERE step_key = ANY($1::text[])
      UNION ALL
      SELECT c.worker_id, a.step_key, a.completed_on, a.updated_at FROM hr_application_steps a JOIN hr_cases c ON c.id=a.case_id WHERE a.step_key = ANY($1::text[])
    ), latest AS (
      SELECT DISTINCT ON (worker_id, step_key) worker_id, step_key, completed_on FROM s ORDER BY worker_id, step_key, updated_at DESC
    )
    SELECT w.id AS worker_id, w.name AS worker_name, w.agency_id,
      to_char(MAX(CASE WHEN l.step_key='medical' THEN l.completed_on END),'YYYY-MM-DD') AS medical_on,
      to_char(MAX(CASE WHEN l.step_key='medical_expiry' THEN l.completed_on END),'YYYY-MM-DD') AS medical_expiry_on,
      to_char(MAX(CASE WHEN l.step_key='contract_issue' THEN l.completed_on END),'YYYY-MM-DD') AS contract_issued_on,
      COALESCE(BOOL_OR(l.step_key='actual_entry' AND l.completed_on IS NOT NULL), FALSE) AS arrived,
      jsonb_object_agg(l.step_key, to_char(l.completed_on,'YYYY-MM-DD')) AS step_dates,
      (SELECT h.medical_status FROM hr_worker_health_training h WHERE h.worker_id=w.id) AS medical_status,
      (SELECT ${caseTaiwanAgencySql()} FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id
        WHERE c.worker_id=w.id AND c.status<>'closed' ORDER BY c.id DESC LIMIT 1) AS taiwan_agency_id
    FROM hr_workers w JOIN latest l ON l.worker_id=w.id
    WHERE w.status='active' AND ($2::bigint[] IS NULL OR w.id = ANY($2::bigint[]))
    GROUP BY w.id, w.name, w.agency_id`, [STEP_KEYS, workerIds]);
}

// 目前該提醒的清單。kinds 可限制種類（工人本人只看體檢）。
export async function collectExpiryReminders(run = query, { workerIds = null, kinds = null, today = taipeiToday() } = {}) {
  const rows = await loadExpiryInputs(run, workerIds);
  const result = [];
  for (const row of rows) {
    const reminders = buildExpiryReminders({ medicalOn: row.medical_on, medicalExpiryOn: row.medical_expiry_on, contractIssuedOn: row.contract_issued_on, arrived: row.arrived, medicalStatus: row.medical_status }, today);
    reminders.push(...buildPostArrivalReminders({ steps: row.step_dates || {}, medicalStatus: row.medical_status || 'not_scheduled' }, today));
    for (const reminder of reminders) {
      if (kinds && !kinds.includes(reminder.kind)) continue;
      result.push({ ...reminder, workerId: Number(row.worker_id), workerName: row.worker_name, agencyId: row.agency_id ? Number(row.agency_id) : null,
        taiwanAgencyId: row.taiwan_agency_id ? Number(row.taiwan_agency_id) : null });
    }
  }
  return result.sort((a, b) => a.daysLeft - b.daysLeft);
}

// 依登入者角色決定畫面上看得到哪些提醒：管理者與仲介看全部；工人看自己的體檢
// 與入境後在台期限（居留證／健檢／護照，第四輪第 9 項，逾期罰工人本人）；其他角色不顯示。
export function reminderKindsForRole(role) {
  if (role === 'admin' || role === 'agency') return ['medical', 'medical_recheck', 'contract', ...POST_ARRIVAL_KINDS];
  if (role === 'worker') return ['medical', 'medical_recheck', ...WORKER_POST_ARRIVAL_KINDS];
  return null;
}

export function ensureLogTable() { return migrateOnce('expiry-reminder-log', migrateLogTable); }
async function migrateLogTable() {
  await query(`CREATE TABLE IF NOT EXISTS hr_expiry_reminder_log (
    worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    due_on DATE NOT NULL,
    phase TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (worker_id, kind, due_on, phase)
  )`);
}

// 入境後事項由台灣仲介辦理；護照同時通知兩邊；原本的體檢／核准函維持菲律賓仲介。
export function recipientAgencyIds({ kind, agencyId, taiwanAgencyId }) {
  const ids = kind === 'medical_recheck' || POST_ARRIVAL_KINDS.includes(kind)
    ? kind === 'passport_expiry' ? [agencyId, taiwanAgencyId] : [taiwanAgencyId]
    : [agencyId];
  return ids.filter(Boolean);
}

// 收件人：體檢與在台期限（居留證／健檢／護照）→ 工人本人 ＋ 對應仲介成員；
// 合約核准函 → 菲律賓仲介成員（啟用中會員皆可，收件匣不需要 LINE/email）。
export const workerGetsReminder = kind =>
  ['medical', 'medical_recheck'].includes(kind) || WORKER_POST_ARRIVAL_KINDS.includes(kind);
async function reminderRecipients(reminder) {
  return query(`SELECT DISTINCT m.id, m.line_user_id, m.email, m.role FROM hr_members m
    WHERE m.active=TRUE
      AND (($1::boolean AND m.role='worker' AND m.worker_id=$2) OR (m.role='agency' AND m.agency_id = ANY($3::bigint[])))`,
  [workerGetsReminder(reminder.kind), reminder.workerId, recipientAgencyIds(reminder)]);
}

// 每個「工人＋種類＋到期日＋階段（快到期／已過期）」只推一次；先寫入紀錄再推播，避免兩個程序同時送出。
// 一個人都沒送達時會刪掉紀錄，下次排程再試。
export async function sendDueExpiryReminders({ now = new Date() } = {}) {
  await ensureLogTable();
  const reminders = await collectExpiryReminders(query, { today: taipeiToday(now) });
  let sent = 0;
  for (const reminder of reminders) {
    const phase = reminder.overdue ? 'overdue' : 'upcoming';
    const claimed = await query(`INSERT INTO hr_expiry_reminder_log(worker_id,kind,due_on,phase) VALUES($1,$2,$3::date,$4)
      ON CONFLICT DO NOTHING RETURNING worker_id`, [reminder.workerId, reminder.kind, reminder.dueOn, phase]);
    if (!claimed.length) continue;
    const recipients = await reminderRecipients(reminder);
    const delivered = await notifyMembersWeb(recipients,
      language => (POST_ARRIVAL_KINDS.includes(reminder.kind) ? postArrivalMessage(language, reminder) : expiryMessage(language, reminder)),
      { tag: `hr-expiry-${reminder.kind}`, url: '/hr' });
    if (!delivered) await query('DELETE FROM hr_expiry_reminder_log WHERE worker_id=$1 AND kind=$2 AND due_on=$3::date AND phase=$4', [reminder.workerId, reminder.kind, reminder.dueOn, phase]);
    sent += delivered;
  }
  return { sent };
}

// 伺服器啟動後執行：2 分鐘後先跑一次，之後每 6 小時一次。任何錯誤只記錄，不影響網站。
export function startExpiryReminderJob({ intervalMs = 6 * 60 * 60 * 1000, firstDelayMs = 2 * 60 * 1000 } = {}) {
  if (globalThis.__hrExpiryReminderJob) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    // 訓練中心提醒只由行程提醒 job 驅動（每 30 分鐘），這裡不再重複掃描（第四輪第 3 項）。
    try {
      await recordJobRun('expiry-reminders', () => sendDueExpiryReminders());
      // 案件費用到期催收（第 13 項）：同一排程，失敗不影響其他提醒。
      await sendStalledPushes().catch(error => console.error('hr_stalled_push_failed', error?.code || error?.message || 'error'));
      await sendDueCaseFeeReminders(pool, { today: taipeiToday() })
        .catch(error => console.error('hr_case_fee_reminder_failed', error?.code || error?.message || 'error'));
    } catch (error) { console.error('hr_expiry_reminder_job_failed', error?.code || error?.message || 'error'); } finally { running = false; }
  };
  globalThis.__hrExpiryReminderJob = { first: setTimeout(run, firstDelayMs), repeat: setInterval(run, intervalMs) };
  globalThis.__hrExpiryReminderJob.first.unref?.();
  globalThis.__hrExpiryReminderJob.repeat.unref?.();
}

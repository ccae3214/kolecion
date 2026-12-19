// 行程提醒的資料層：讀出今天的體檢／上課／考試、寄送（含防重複）與背景排程。規則與文字在 hr-schedule-reminders.js。
import { query } from '@/lib/db';
import { taipeiToday } from '@/lib/hr-expiry-reminders';
import { defaultLanguageForRole, emailChannelFor, mailConfigured, sendTextMail } from '@/lib/hr-mail';
import { buildScheduleItems, inReminderWindow, scheduleMessage, scheduleModeFrom } from '@/lib/hr-schedule-reminders';
import { migrateOnce } from './migrate-once.js';

const STEP_KEYS = ['medical', 'pdos', 'owwa'];

// 今天的進度項目（工作者層級與案件層級誰較新就用誰，與到期提醒一致）與今天開課／考試的訓練班。
export async function loadTodaySchedule(run = query, today = taipeiToday()) {
  const steps = await run(`WITH s AS (
      SELECT worker_id, step_key, started_on, completed_on, updated_at FROM hr_worker_progress_steps WHERE step_key = ANY($1::text[])
      UNION ALL
      SELECT c.worker_id, a.step_key, a.started_on, a.completed_on, a.updated_at FROM hr_application_steps a JOIN hr_cases c ON c.id=a.case_id WHERE a.step_key = ANY($1::text[])
    ), latest AS (
      SELECT DISTINCT ON (worker_id, step_key) worker_id, step_key, started_on, completed_on FROM s ORDER BY worker_id, step_key, updated_at DESC
    )
    SELECT l.worker_id, l.step_key FROM latest l JOIN hr_workers w ON w.id=l.worker_id
    WHERE w.status='active' AND ((l.step_key IN ('medical','pdos') AND l.completed_on=$2::date) OR (l.step_key='owwa' AND l.started_on=$2::date))`,
  [STEP_KEYS, today]);
  let classes = [];
  try {
    classes = await run(`SELECT e.worker_id, c.id AS class_id, c.name AS class_name, c.exam_location,
        to_char(c.training_start_date,'YYYY-MM-DD') AS start_on, to_char(c.exam_date,'YYYY-MM-DD') AS exam_on
      FROM hr_tc_enrollments e JOIN hr_tc_classes c ON c.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id
      WHERE w.status='active' AND (c.training_start_date=$1::date OR c.exam_date=$1::date)`, [today]);
  } catch { /* 還沒有訓練中心的資料表 */ }
  return buildScheduleItems({ steps, classes }, today);
}

export function ensureScheduleLogTable() { return migrateOnce('schedule-reminder-log', migrateLogTable); }
async function migrateLogTable() {
  await query(`CREATE TABLE IF NOT EXISTS hr_schedule_reminder_log (
    worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT '',
    on_date DATE NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (worker_id, kind, ref, on_date)
  )`);
}

// 收件人：工作者本人的會員帳號。email 模式只寄給沒綁 LINE、有 email 的人；all 模式有綁 LINE 的也用 LINE。
// 另外：有聊天室通道時，每位會員都會收到一則（memberId），沒有 LINE／email 可用的只收聊天室。
async function scheduleRecipients(run, workerId, mode, withChat = false) {
  const rows = await run(`SELECT id, line_user_id, email, role FROM hr_members
    WHERE active=TRUE AND role='worker' AND worker_id=$1`, [workerId]);
  const recipients = [];
  for (const row of rows) {
    const memberId = withChat && row.id ? Number(row.id) : null;
    if (row.line_user_id) {
      let language = defaultLanguageForRole(row.role);
      if (mode === 'all' || memberId) {
        try {
          const settings = await run('SELECT preferred_language FROM hr_line_member_settings WHERE line_user_id=$1', [row.line_user_id]);
          language = settings?.[0]?.preferred_language || language;
        } catch { /* 還沒有語言設定表就用預設語言 */ }
      }
      if (mode === 'all') recipients.push({ memberId, lineUserId: row.line_user_id, language });
      else if (memberId) recipients.push({ memberId, language });
    } else {
      const email = emailChannelFor(row);
      if (email || memberId) recipients.push({ memberId, ...(email ? { email } : {}), language: defaultLanguageForRole(row.role) });
    }
  }
  return recipients;
}

/**
 * 寄出今天的行程提醒。每個「工作者＋種類＋班級＋日期」只寄一次；先寫紀錄再寄，一個人都沒寄成功就刪掉紀錄、下次再試。
 * deps（測試用）：run、mail(email, text, language)、push(lineUserId, text)、env、now。
 */
export async function sendTodayScheduleReminders(deps = {}) {
  const env = deps.env || process.env;
  const now = deps.now || new Date();
  const run = deps.run || query;
  const mode = scheduleModeFrom(env);
  if (mode === 'off') return { skipped: 'off', sent: 0 };
  if (!deps.ignoreWindow && !inReminderWindow(now)) return { skipped: 'outside_window', sent: 0 };
  const mail = deps.mail || (mailConfigured(env) ? (to, text, lang) => sendTextMail(to, text, { lang, env }) : null);
  const push = deps.push || (mode === 'all' && env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN ? (await import('@/lib/hr-line-bot')).pushLineMessage : null);
  // 聊天室通道：測試傳入 deps.run 但沒傳 deps.chat 時關閉；deps.chat = null 可明確關閉
  const chat = deps.chat !== undefined ? deps.chat : (deps.run ? null : (await import('@/lib/hr-chat-notices-db')).postNotice);
  if (!mail && !push && !chat) return { skipped: 'no_channel', sent: 0 };
  if (!deps.run) await ensureScheduleLogTable();
  const today = taipeiToday(now);
  let sent = 0;
  for (const item of await loadTodaySchedule(run, today)) {
    const claimed = await run(`INSERT INTO hr_schedule_reminder_log(worker_id,kind,ref,on_date) VALUES($1,$2,$3,$4::date)
      ON CONFLICT DO NOTHING RETURNING worker_id`, [item.workerId, item.kind, item.ref, today]);
    if (!claimed?.length) continue;
    let delivered = 0;
    for (const recipient of await scheduleRecipients(run, item.workerId, mode, !!chat)) {
      const text = scheduleMessage(recipient.language, item);
      let ok = false;
      if (chat && recipient.memberId) {
        try { await chat(recipient.memberId, String(text)); ok = true; } catch (error) { console.error('hr_schedule_reminder_chat_failed', error?.message || 'error'); }
      }
      try {
        if (recipient.lineUserId && push) { await push(recipient.lineUserId, text); ok = true; }
        else if (recipient.email && mail) { await mail(recipient.email, text, recipient.language); ok = true; }
      } catch (error) {
        console.error(recipient.lineUserId ? 'hr_schedule_reminder_push_failed' : 'hr_schedule_reminder_email_failed', error?.message || 'error');
      }
      if (ok) delivered += 1;
    }
    if (!delivered) await run('DELETE FROM hr_schedule_reminder_log WHERE worker_id=$1 AND kind=$2 AND ref=$3 AND on_date=$4::date', [item.workerId, item.kind, item.ref, today]);
    sent += delivered;
  }
  return { sent };
}

// 伺服器啟動後執行：3 分鐘後先跑一次，之後每 30 分鐘一次（只在台北時間 7:00–20:00 之間寄）。任何錯誤只記錄，不影響網站。
export function startScheduleReminderJob({ intervalMs = 30 * 60 * 1000, firstDelayMs = 3 * 60 * 1000 } = {}) {
  if (globalThis.__hrScheduleReminderJob) return;
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try { await sendTodayScheduleReminders(); } catch (error) { console.error('hr_schedule_reminder_job_failed', error?.code || error?.message || 'error'); } finally { running = false; }
  };
  globalThis.__hrScheduleReminderJob = { first: setTimeout(runOnce, firstDelayMs), repeat: setInterval(runOnce, intervalMs) };
  globalThis.__hrScheduleReminderJob.first.unref?.();
  globalThis.__hrScheduleReminderJob.repeat.unref?.();
}

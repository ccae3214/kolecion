// 行程提醒的資料層：讀出今天的體檢／上課／考試、寄送（含防重複）與背景排程。規則與文字在 hr-schedule-reminders.js。
import { query } from '@/lib/db';
import { taipeiToday } from '@/lib/hr-expiry-reminders';
import { notifyMembersWeb } from '@/lib/hr-web-notify';
import { buildScheduleItems, inReminderWindow, scheduleMessage, scheduleModeFrom } from '@/lib/hr-schedule-reminders';
import { migrateOnce } from './migrate-once.js';
import { sendTcReminders } from '@/lib/hr-tc-reminders-store';
import { recordJobRun } from '@/lib/hr-job-runs-store';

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

// 收件人：工作者本人的會員帳號（啟用中即可，收件匣＋網頁推播，沒收到推播時 email 備援）。
async function scheduleRecipients(run, workerId) {
  return run(`SELECT id, line_user_id, email, role FROM hr_members
    WHERE active=TRUE AND role='worker' AND worker_id=$1`, [workerId]);
}

/**
 * 寄出今天的行程提醒。每個「工作者＋種類＋班級＋日期」只寄一次；先寫紀錄再寄，一個人都沒寄成功就刪掉紀錄、下次再試。
 * deps（測試用）：run、notify(recipients, buildText, options)、env、now、ignoreWindow。
 */
export async function sendTodayScheduleReminders(deps = {}) {
  const env = deps.env || process.env;
  const now = deps.now || new Date();
  const run = deps.run || query;
  const mode = scheduleModeFrom(env);
  if (mode === 'off') return { skipped: 'off', sent: 0 };
  if (!deps.ignoreWindow && !inReminderWindow(now)) return { skipped: 'outside_window', sent: 0 };
  const notify = deps.notify || ((recipients, build, options) => notifyMembersWeb(recipients, build, { ...options, deps }));
  if (!deps.run) await ensureScheduleLogTable();
  const today = taipeiToday(now);
  let sent = 0;
  for (const item of await loadTodaySchedule(run, today)) {
    const claimed = await run(`INSERT INTO hr_schedule_reminder_log(worker_id,kind,ref,on_date) VALUES($1,$2,$3,$4::date)
      ON CONFLICT DO NOTHING RETURNING worker_id`, [item.workerId, item.kind, item.ref, today]);
    if (!claimed?.length) continue;
    const recipients = await scheduleRecipients(run, item.workerId);
    const delivered = await notify(recipients, language => scheduleMessage(language, item), { tag: `hr-schedule-${item.kind}` });
    if (!delivered) await run('DELETE FROM hr_schedule_reminder_log WHERE worker_id=$1 AND kind=$2 AND ref=$3 AND on_date=$4::date', [item.workerId, item.kind, item.ref, today]);
    sent += delivered;
  }
  // 字卡間隔複習到期提醒：每位工人每天最多一則（同一個 log 表防重複）。
  try {
    const due = await run(`SELECT f.worker_id, COUNT(*)::int AS due_count FROM hr_flashcard_progress f
      JOIN hr_workers w ON w.id=f.worker_id
      WHERE w.status='active' AND f.next_review_at IS NOT NULL AND f.next_review_at <= NOW()
      GROUP BY f.worker_id`);
    for (const row of due || []) {
      const claimed = await run(`INSERT INTO hr_schedule_reminder_log(worker_id,kind,ref,on_date) VALUES($1,'flashcard-review','',$2::date)
        ON CONFLICT DO NOTHING RETURNING worker_id`, [row.worker_id, today]);
      if (!claimed?.length) continue;
      const recipients = await scheduleRecipients(run, row.worker_id);
      const count = Number(row.due_count) || 0;
      const delivered = await notify(recipients, language => (language === 'zh'
        ? `字卡複習時間到\n你有 ${count} 張中文單字卡到期要複習，打開訓練課程練習一下吧。`
        : language === 'tl'
          ? `Oras na para mag-review\nMay ${count} Chinese flashcard na kailangang i-review. Buksan ang training course at mag-practice.`
          : `Flashcard review time\nYou have ${count} Chinese flashcard(s) due for review. Open your training course and practice.`),
        { tag: 'hr-flashcard-review' });
      if (!delivered) await run(`DELETE FROM hr_schedule_reminder_log WHERE worker_id=$1 AND kind='flashcard-review' AND ref='' AND on_date=$2::date`, [row.worker_id, today]);
      sent += delivered;
    }
  } catch { /* 字卡表還沒建立時跳過 */ }
  return { sent };
}

// 伺服器啟動後執行：3 分鐘後先跑一次，之後每 30 分鐘一次（只在台北時間 7:00–20:00 之間寄）。任何錯誤只記錄，不影響網站。
export function startScheduleReminderJob({ intervalMs = 30 * 60 * 1000, firstDelayMs = 3 * 60 * 1000 } = {}) {
  if (globalThis.__hrScheduleReminderJob) return;
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    // 訓練中心提醒的唯一驅動（第四輪第 3 項）：到期提醒 job 不再重複掃。
    try {
      await recordJobRun('schedule-reminders', () => sendTodayScheduleReminders());
      await recordJobRun('tc-reminders', () => sendTcReminders());
    } catch (error) { console.error('hr_schedule_reminder_job_failed', error?.code || error?.message || 'error'); } finally { running = false; }
  };
  globalThis.__hrScheduleReminderJob = { first: setTimeout(runOnce, firstDelayMs), repeat: setInterval(runOnce, intervalMs) };
  globalThis.__hrScheduleReminderJob.first.unref?.();
  globalThis.__hrScheduleReminderJob.repeat.unref?.();
}

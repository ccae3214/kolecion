// 訓練中心定時提醒（第 5、12 項）：接既有 schedule／expiry 背景排程執行，
// 通知走 hr-member-notices（收件匣＋網頁推播＋email 備援）。
//   ・老師證照到期前 60／30／7 天與已過期（30 天內，避免上線時通知歷史過期證照）→ 推播所屬訓練中心
//   ・開課前 3 天與 1 天 → 提醒該班學員與訓練中心
//   ・結訓（依既有 deriveTrainingStatus 推導：報名班別結訓日都已過、尚未取證）
//     → 通知學員與中心；只掃最近 14 天結訓者，避免上線時通知歷史學員
//   ・例外高風險（第二輪第 12 項）：證據未達標、期限（考證日優先）30 天內且風險 high，
//     未放行者 → 通知菲律賓仲介（雇主摘要），7 天冷卻防重複（agency alert log 節流）
//   ・期限全鏈風險（第二輪第 16 項）：結訓→考證→取證→PDOS→OEC→出發/入境任一環
//     來不及（late）或緩衝緊繃（tight）且瓶頸在發送窗內 → 通知中心＋菲律賓仲介
//     （雇主摘要），7 天冷卻；缺日期無法判定（unknown）只在中心今天頁顯示、不發通知
//     （避免缺資料者被反覆通知），只示警不擋流程
// 防重複：hr_tc_reminder_log 以 (kind, ref, phase, on_date) 先 claim 再發送；
// 一個人都沒送達就刪掉 claim，下次排程再試（與既有提醒機制一致）。
import { query } from '@/lib/db';
import { taipeiToday } from '@/lib/hr-expiry-reminders';
import { inReminderWindow } from '@/lib/hr-schedule-reminders';
import { migrateOnce } from './migrate-once.js';
import { daysBetween, teacherCertExpiryMessage, teacherCertReminderPhase } from '@/lib/hr-tc-teacher-cert';
import { deriveTrainingStatus, learningEvidence, completionRisk } from '@/lib/hr-training-auto-status';
import { notifyClassStartingSoon, notifyTeacherCertExpiry, notifyTrainingCompleted, notifyTcLaggingEscalation, notifyTcAgencyAlert } from '@/lib/hr-member-notices';
import { notifyTcNudge } from '@/lib/hr-tc-nudge';
import { laggingAutoPhase, tuitionAutoPhase, autoNudgeTooSoon, daysBetweenDates } from '@/lib/hr-tc-followup';
import { readDeadlineChains } from '@/lib/hr-tc-deadline-chain-store';
import { logError } from './hr-error.js';
import { deadlineChainShouldAlert, deadlineChainSummary, deadlineChainTrail } from '@/lib/hr-tc-deadline-chain';

export const CLASS_SOON_DAYS = [3, 1];
export const COMPLETED_WINDOW_DAYS = 14;

// 查詢失敗只允許「資料表還沒建立」（42P01）降級跳過；其他錯誤（欄位寫錯、結構漂移）
// 必須現形上拋，讓 recordJobRun 記 failed，不要吞成「寄了 0 封」假裝成功。
function rethrowUnlessMissingTable(error, event) {
  if (error?.code === '42P01') return 0;
  logError(event, error);
  throw error;
}

export function ensureTcReminderLogTable() { return migrateOnce('tc-reminder-log', migrateLogTable); }
async function migrateLogTable() {
  await query(`CREATE TABLE IF NOT EXISTS hr_tc_reminder_log (
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    phase TEXT NOT NULL,
    on_date DATE NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (kind, ref, phase, on_date)
  )`);
}

const addDays = (dateText, days) => {
  const d = new Date(`${dateText}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// claim 成功才執行 send；send 回傳 0（沒人送達）或丟錯就釋放 claim。
async function claimAndSend(run, { kind, ref, phase, onDate }, send) {
  const claimed = await run(`INSERT INTO hr_tc_reminder_log(kind,ref,phase,on_date) VALUES($1,$2,$3,$4::date)
    ON CONFLICT DO NOTHING RETURNING kind`, [kind, String(ref), String(phase), onDate]);
  if (!claimed?.length) return 0;
  try {
    const delivered = await send();
    if (!delivered) await run('DELETE FROM hr_tc_reminder_log WHERE kind=$1 AND ref=$2 AND phase=$3 AND on_date=$4::date', [kind, String(ref), String(phase), onDate]);
    return delivered || 0;
  } catch (error) {
    await run('DELETE FROM hr_tc_reminder_log WHERE kind=$1 AND ref=$2 AND phase=$3 AND on_date=$4::date', [kind, String(ref), String(phase), onDate]).catch(() => {});
    throw error;
  }
}

async function teacherCertReminders(run, today, deps) {
  let holdings;
  try {
    holdings = await run(`SELECT tc.id, tc.expires_date::text AS expires_on, t.name AS teacher_name, t.center_id,
        c.name AS certification_name
      FROM hr_tc_teacher_certifications tc
      JOIN hr_tc_teachers t ON t.id=tc.teacher_id
      JOIN hr_tc_certifications c ON c.id=tc.certification_id
      WHERE tc.expires_date IS NOT NULL AND t.active AND c.active
        AND tc.expires_date <= $1::date + 60 AND tc.expires_date >= $1::date - 30`, [today]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_teacher_cert_query_failed'); }
  let sent = 0;
  for (const row of holdings || []) {
    const expiresOn = String(row.expires_on).slice(0, 10);
    const phase = teacherCertReminderPhase(expiresOn, today);
    if (!phase) continue;
    const daysLeft = daysBetween(today, expiresOn);
    sent += await claimAndSend(run, { kind: 'teacher-cert-expiry', ref: row.id, phase, onDate: expiresOn }, () =>
      notifyTeacherCertExpiry({
        centerId: row.center_id,
        buildText: language => teacherCertExpiryMessage(language, {
          teacherName: row.teacher_name, certificationName: row.certification_name, expiresDate: expiresOn, daysLeft,
        }),
      }, deps));
  }
  return sent;
}

async function classSoonReminders(run, today, deps) {
  let classes;
  try {
    classes = await run(`SELECT id, to_char(training_start_date,'YYYY-MM-DD') AS start_on
      FROM hr_tc_classes WHERE training_start_date = ANY($1::date[])`,
    [CLASS_SOON_DAYS.map(days => addDays(today, days))]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_class_soon_query_failed'); }
  let sent = 0;
  for (const row of classes || []) {
    const days = daysBetween(today, row.start_on);
    if (!CLASS_SOON_DAYS.includes(days)) continue;
    sent += await claimAndSend(run, { kind: 'class-start-soon', ref: row.id, phase: `${days}d`, onDate: row.start_on }, () =>
      notifyClassStartingSoon({ classId: row.id, days }, deps));
  }
  return sent;
}

async function completedReminders(run, today, deps) {
  let rows;
  try {
    // 每位學員的全部報名班別（結訓日、是否已有批次發證、中心、班名），
    // 用既有 deriveTrainingStatus 推導；只處理最近結訓者。
    rows = await run(`SELECT w.id AS worker_id, w.name AS worker_name,
        json_agg(json_build_object('end', to_char(cl.training_end_date,'YYYY-MM-DD'),
          'issued', EXISTS(SELECT 1 FROM hr_tc_certification_records r WHERE r.worker_id=en.worker_id AND r.class_id=cl.id AND r.status='obtained')
            OR EXISTS(SELECT 1 FROM hr_tc_batches b WHERE b.class_id=cl.id AND b.status='issued'
              AND (NOT b.has_roster OR EXISTS(SELECT 1 FROM hr_tc_batch_students bs
                WHERE bs.batch_id=b.id AND bs.worker_id=en.worker_id AND bs.result<>'failed'))
              AND NOT EXISTS(SELECT 1 FROM hr_tc_certification_records r
                WHERE r.batch_id=b.id AND r.worker_id=en.worker_id AND r.status IN ('failed','revoked'))),
          'center_id', cl.center_id, 'class_name', cl.name) ORDER BY cl.training_end_date) AS classes,
        (EXISTS(SELECT 1 FROM hr_tc_certification_records r WHERE r.worker_id=w.id AND r.status='obtained')
          OR EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.name='CAV／NC2 TESDA' AND d.applicable AND d.status='approved')) AS certificate_approved,
        MAX(cl.training_end_date)::text AS last_end_on
      FROM hr_tc_enrollments en
      JOIN hr_tc_classes cl ON cl.id=en.class_id
      JOIN hr_workers w ON w.id=en.worker_id
      GROUP BY w.id, w.name
      HAVING MAX(cl.training_end_date) < $1::date AND MAX(cl.training_end_date) >= $1::date - ${COMPLETED_WINDOW_DAYS}`, [today]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_completed_query_failed'); }
  let sent = 0;
  for (const row of rows || []) {
    const classes = Array.isArray(row.classes) ? row.classes : [];
    const { status } = deriveTrainingStatus({
      manualStatus: 'not_scheduled', classes, certificateApproved: row.certificate_approved, today,
    });
    if (status !== 'completed') continue; // 已取證者由批次發證通知，不重複
    const last = classes[classes.length - 1] || {};
    sent += await claimAndSend(run,
      { kind: 'training-completed', ref: row.worker_id, phase: 'completed', onDate: String(row.last_end_on).slice(0, 10) },
      () => notifyTrainingCompleted({
        workerId: row.worker_id, workerName: row.worker_name,
        centerIds: [...new Set(classes.map(item => item.center_id))],
        className: last.class_name || '',
      }, deps));
  }
  return sent;
}

// ---- 第二輪第 7 項：自動催排程＋升級 ----
// 落後：已繳費、已開班、未結訓、課程未完成者，距上次學習（或開課日）
// 7 天自動催學員 → 14 天再催＋通知中心 → 21 天升級仲介＋中心（不再催學員）。
// 防重複：提醒紀錄表以 (lagging-auto, enrollment, phase, 本次落後起點日) claim，
// 學員重新學習後落後起點改變，下一輪才會再催；同 kind 催促間隔下限再擋一層（不騷擾）。
const AUTO_NUDGE_RUN_LIMIT = 200;
async function recordAutoNudge(run, enrollmentId, kind, phase, delivered) {
  await run(`INSERT INTO hr_tc_nudges(enrollment_id, kind, actor_member_id, source, phase, delivered_count)
    VALUES($1,$2,NULL,'auto',$3,$4)`, [enrollmentId, kind, phase, delivered]).catch(() => {});
}

async function laggingAutoReminders(run, today, deps) {
  let rows;
  try {
    rows = await run(`SELECT e.id AS enrollment_id, e.worker_id, w.name AS worker_name, w.agency_id,
        cl.center_id, cl.name AS class_name, co.name AS course_name, ctr.display_name AS center_name,
        to_char(cl.training_start_date,'YYYY-MM-DD') AS start_on,
        to_char(cl.training_end_date,'YYYY-MM-DD') AS end_on,
        (SELECT COUNT(*)::int FROM hr_tc_course_units u WHERE u.course_id=cl.course_id) AS units_total,
        (SELECT COUNT(*)::int FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id
          WHERE p.worker_id=e.worker_id AND u.course_id=cl.course_id) AS units_done,
        (SELECT MAX(x.at) FROM (
          SELECT MAX(p.completed_at) AS at FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id
            WHERE p.worker_id=e.worker_id AND u.course_id=cl.course_id
          UNION ALL SELECT MAX(q.created_at) FROM hr_tc_quiz_results q JOIN hr_tc_course_units u ON u.id=q.unit_id
            WHERE q.worker_id=e.worker_id AND u.course_id=cl.course_id
          UNION ALL SELECT MAX(f.updated_at) FROM hr_flashcard_progress f WHERE f.worker_id=e.worker_id
          UNION ALL SELECT MAX(a.updated_at) FROM hr_learning_activity a WHERE a.worker_id=e.worker_id
        ) AS x) AS last_activity_at,
        (SELECT MAX(n.created_at) FROM hr_tc_nudges n WHERE n.enrollment_id=e.id AND n.kind='lagging') AS last_nudge_at
      FROM hr_tc_enrollments e
      JOIN hr_tc_classes cl ON cl.id=e.class_id
      JOIN hr_tc_courses co ON co.id=cl.course_id
      JOIN hr_workers w ON w.id=e.worker_id
      JOIN hr_members ctr ON ctr.id=cl.center_id
      WHERE e.payment_status='paid' AND cl.training_start_date <= $1::date
        AND cl.training_end_date >= $1::date
      ORDER BY e.id LIMIT ${AUTO_NUDGE_RUN_LIMIT}`, [today]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_lagging_query_failed'); }
  const notifyNudge = deps.notifyNudge || (args => notifyTcNudge(args, deps));
  const notifyEscalation = deps.notifyEscalation || (args => notifyTcLaggingEscalation(args, deps));
  let sent = 0;
  for (const row of rows || []) {
    const total = Number(row.units_total) || 0;
    const done = Number(row.units_done) || 0;
    if (!total || done >= total) continue; // 課程已完成不催
    const lastActivityOn = row.last_activity_at ? String(row.last_activity_at).slice(0, 10) : null;
    const episodeStart = lastActivityOn && lastActivityOn > row.start_on ? lastActivityOn : row.start_on;
    const inactiveDays = daysBetweenDates(episodeStart, today);
    const phase = laggingAutoPhase(inactiveDays);
    if (!phase) continue;
    if (autoNudgeTooSoon({ kind: 'lagging', lastAt: row.last_nudge_at })) continue;
    sent += await claimAndSend(run,
      { kind: 'lagging-auto', ref: row.enrollment_id, phase: phase.phase, onDate: episodeStart },
      async () => {
        let delivered = 0;
        if (phase.notifyStudent) {
          const studentSent = await notifyNudge({
            kind: 'lagging', workerId: row.worker_id, today,
            row: { ...row, units_done: done, units_total: total, days_to_end: daysBetweenDates(today, row.end_on) },
          });
          await recordAutoNudge(run, row.enrollment_id, 'lagging', phase.phase, studentSent);
          delivered += studentSent;
        }
        if (phase.notifyCenter || phase.notifyAgency) {
          delivered += await notifyEscalation({
            centerId: row.center_id, agencyId: row.agency_id, workerName: row.worker_name,
            className: row.class_name, days: inactiveDays, escalateAgency: phase.notifyAgency,
          });
        }
        return delivered;
      });
  }
  return sent;
}

// 催繳：未繳／部分繳費且沒有待確認的繳費回報者，開課前 7 天、1 天、開課後、
// 開課後 7 天各自動催一次（claim 防重複）；學員已回報繳費等確認時不催（不騷擾）。
async function tuitionAutoReminders(run, today, deps) {
  let rows;
  try {
    rows = await run(`SELECT e.id AS enrollment_id, e.worker_id, e.payment_status, e.amount_paid,
        cl.center_id, cl.name AS class_name, co.name AS course_name, co.fee, co.currency,
        ctr.display_name AS center_name,
        to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
        COALESCE(tc.payment_instructions,'') AS payment_instructions,
        (SELECT MAX(n.created_at) FROM hr_tc_nudges n WHERE n.enrollment_id=e.id AND n.kind='tuition') AS last_nudge_at
      FROM hr_tc_enrollments e
      JOIN hr_tc_classes cl ON cl.id=e.class_id
      JOIN hr_tc_courses co ON co.id=cl.course_id
      JOIN hr_members ctr ON ctr.id=cl.center_id
      LEFT JOIN hr_training_centers tc ON tc.id=cl.center_id
      WHERE e.payment_status IN ('unpaid','partial') AND e.payment_reported_at IS NULL
        AND cl.training_start_date <= $1::date + 7 AND cl.training_start_date >= $1::date - 30
      ORDER BY e.id LIMIT ${AUTO_NUDGE_RUN_LIMIT}`, [today]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_tuition_query_failed'); }
  const notifyNudge = deps.notifyNudge || (args => notifyTcNudge(args, deps));
  let sent = 0;
  for (const row of rows || []) {
    const phase = tuitionAutoPhase(daysBetweenDates(today, row.training_start_date));
    if (!phase) continue;
    if (autoNudgeTooSoon({ kind: 'tuition', lastAt: row.last_nudge_at })) continue;
    // 部分繳費只催剩餘金額（同幣別才算得出，否則維持課程費用文案）。
    const remaining = row.payment_status === 'partial' && row.fee != null && row.amount_paid != null
      ? Math.max(Number(row.fee) - Number(row.amount_paid), 0) : null;
    sent += await claimAndSend(run,
      { kind: 'tuition-auto', ref: row.enrollment_id, phase, onDate: row.training_start_date },
      async () => {
        const delivered = await notifyNudge({
          kind: 'tuition', workerId: row.worker_id, today,
          row: remaining !== null && remaining > 0 ? { ...row, fee: remaining } : row,
        });
        await recordAutoNudge(run, row.enrollment_id, 'tuition', phase, delivered);
        return delivered;
      });
  }
  return sent;
}

// 例外高風險掃描：每筆報名聚合證據（單元／測驗／出席），與畫面例外清單同一套口徑
// （測驗分母全部單元、進行中班沒點名警告、考證日為風險期限、結訓後不再列）。
async function highRiskReminders(run, today, deps) {
  let rows;
  try {
    rows = await run(`SELECT e.id AS enrollment_id, e.worker_id, w.name AS worker_name,
        cl.name AS class_name,
        to_char(cl.training_end_date,'YYYY-MM-DD') AS end_on,
        to_char(cl.exam_date,'YYYY-MM-DD') AS exam_on,
        (SELECT COUNT(*)::int FROM hr_tc_course_units u WHERE u.course_id=cl.course_id) AS total_units,
        (SELECT COUNT(DISTINCT p.unit_id)::int FROM hr_tc_unit_progress p
          JOIN hr_tc_course_units u ON u.id=p.unit_id
          WHERE p.worker_id=e.worker_id AND u.course_id=cl.course_id) AS done_units,
        (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
          JOIN hr_tc_course_units u ON u.id=q.unit_id
          WHERE q.worker_id=e.worker_id AND u.course_id=cl.course_id) AS quiz_taken_units,
        (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
          JOIN hr_tc_course_units u ON u.id=q.unit_id
          WHERE q.worker_id=e.worker_id AND q.passed AND u.course_id=cl.course_id) AS quiz_passed_units,
        (SELECT COUNT(*)::int FROM hr_tc_attendance a
          WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed' AND a.status<>'leave') AS attendance_sessions,
        (SELECT COUNT(*)::int FROM hr_tc_attendance a
          WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed' AND a.status IN ('present','late')) AS attendance_attended,
        (SELECT COUNT(DISTINCT a.session_date)::int FROM hr_tc_attendance a
          WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed') AS attendance_days,
        EXISTS(SELECT 1 FROM hr_tc_completion_overrides o WHERE o.enrollment_id=e.id) AS overridden
      FROM hr_tc_enrollments e
      JOIN hr_tc_classes cl ON cl.id=e.class_id
      JOIN hr_workers w ON w.id=e.worker_id
      WHERE cl.training_start_date <= $1::date AND cl.training_end_date >= $1::date
        AND COALESCE(cl.exam_date, cl.training_end_date) <= $1::date + 30
        AND COALESCE(cl.exam_date, cl.training_end_date) >= $1::date`, [today]);
  } catch (error) { return rethrowUnlessMissingTable(error, 'hr_tc_reminder_high_risk_query_failed'); }
  let sent = 0;
  for (const row of rows || []) {
    if (row.overridden) continue; // 已確認放行，不再催仲介
    const evidence = learningEvidence({ ...row, attendanceExpected: true });
    if (evidence.met) continue;
    const percent = row.total_units ? Math.round((row.done_units / row.total_units) * 100) : 100;
    const risk = completionRisk({ percent, endDate: row.end_on, examDate: row.exam_on, today });
    if (risk.level !== 'high' && risk.level !== 'overdue') continue;
    if (risk.daysLeft === null || risk.daysLeft < 0 || risk.daysLeft > 30) continue;
    sent += await notifyTcAgencyAlert({
      kind: 'high_risk', ref: `enrollment:${row.enrollment_id}`, workerId: row.worker_id,
      className: row.class_name, cooldownDays: 7,
      detail: `${risk.basis === 'exam' ? '考證日' : '結訓日'} ${risk.deadline}（剩 ${risk.daysLeft} 天）`,
    }, deps).catch(error => { console.error('hr_tc_high_risk_alert_failed', error?.message || 'Error'); return 0; });
  }
  return sent;
}

// 期限全鏈預警掃描：全站報名逐筆推算（與中心今天頁同一份查詢與口徑）。
// ref 帶 status＋瓶頸環：狀態惡化（tight→late）或瓶頸換環時是新事件可再通知，
// 同一狀態同一瓶頸 7 天冷卻（agency alert log 節流，送達 0 人不寫紀錄）。
async function deadlineChainReminders(run, today, deps) {
  const rows = await readDeadlineChains(run, { today });
  let sent = 0;
  for (const row of rows) {
    if (!deadlineChainShouldAlert(row.chain, today)) continue;
    sent += await notifyTcAgencyAlert({
      kind: 'deadline_chain',
      ref: `enrollment:${row.enrollment_id}:${row.chain.status}:${row.chain.bottleneckKey}`,
      workerId: row.worker_id, centerId: row.center_id,
      className: row.class_name, cooldownDays: 7,
      detail: language => `${deadlineChainSummary(language, row.chain)}\n${deadlineChainTrail(language, row.chain)}`,
    }, deps).catch(error => { console.error('hr_tc_deadline_chain_alert_failed', error?.message || 'Error'); return 0; });
  }
  return sent;
}

/**
 * 跑一次訓練中心定時提醒。deps（測試用）：run、notify 類 deps（inbox/webPush/mail）、now、ignoreWindow。
 * 只在台北時間 7:00–20:00 發送（與行程提醒同一時間窗）。
 */
export async function sendTcReminders(deps = {}) {
  const now = deps.now || new Date();
  if (!deps.ignoreWindow && !inReminderWindow(now)) return { skipped: 'outside_window', sent: 0 };
  const run = deps.run || query;
  if (!deps.run) {
    await ensureTcReminderLogTable();
    // 自動催要讀催促紀錄新欄位與繳費回報欄位，先保證 schema 已升級（冪等）。
    const { ensureTrainingCenterSchema } = await import('@/lib/hr-training-center');
    await ensureTrainingCenterSchema().catch(() => {});
  }
  const today = deps.today || taipeiToday(now);
  const noticeDeps = { ...deps, run };
  let sent = 0;
  sent += await teacherCertReminders(run, today, noticeDeps);
  sent += await classSoonReminders(run, today, noticeDeps);
  sent += await completedReminders(run, today, noticeDeps);
  sent += await laggingAutoReminders(run, today, noticeDeps);
  sent += await tuitionAutoReminders(run, today, noticeDeps);
  sent += await highRiskReminders(run, today, noticeDeps);
  sent += await deadlineChainReminders(run, today, noticeDeps);
  return { sent };
}

import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';

import { requestIsSameOrigin } from '@/lib/request-origin';
import { withIdempotency } from '@/lib/hr-idempotency';
import { quizResultOf } from '@/lib/hr-learning';
import { nextFlashcardSchedule } from '@/lib/hr-flashcard-srs';
// 字卡以詞為主鍵：舊 id 帶 level 前綴（N1-zh-...），寫入前正規化，同一詞一份進度。
const normalizeCardId = (id) => String(id || '').replace(/^(N1|N2|A1|A2)-/, '');
import { learningStreak, earnedBadges, taipeiDate } from '@/lib/hr-learning-streak';
import { assignUnitVocabularyReview } from '@/lib/hr-tc-quiz-review';
import { notifyTcQuizFailedToCenter } from '@/lib/hr-member-notices';
import { recordWorkerLog } from '@/lib/hr-worker-log';
import { describeLearningUnit, describeQuiz } from '@/lib/hr-worker-log-core';
import { selfCheckinDecision } from '@/lib/hr-tc-attendance';
import { logError, errorEnvelope, createDegradedTracker } from '@/lib/hr-error';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 學習系統（閱讀）：工作者讀自己已報名課程的單元內容並標記讀完。
// 系統管理者與訓練中心會員可以預覽（唯讀），訓練中心只能看自己的課程。

const recordActivity = (workerId, kind, unitId = null) => pool.query(
  `INSERT INTO hr_learning_activity(worker_id, activity_date, kind, last_unit_id) VALUES($1,$2,$3,$4)
   ON CONFLICT(worker_id, activity_date) DO UPDATE SET kind=EXCLUDED.kind,
     last_unit_id=COALESCE(EXCLUDED.last_unit_id, hr_learning_activity.last_unit_id), updated_at=NOW()`,
  [workerId, taipeiDate(), kind, unitId]).catch(() => {});
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const fail = (message, status = 400) => NextResponse.json({ error: message }, { status });

async function accessContext() {
  const session = await auth();
  if (!session?.user) return { error: fail('Authentication required', 401) };
  const principal = await getHrPrincipal(session);
  if (principal?.role === 'worker' && principal.worker_id) return { role: 'worker', workerId: principal.worker_id, principal, session };
  if (principal?.role === 'admin') return { role: 'admin' };
  if (principal?.role === 'training_center' && principal.id) return { role: 'training_center', centerId: principal.id };
  return { error: fail('僅工作者、系統管理者或訓練中心會員可使用學習系統。', 403) };
}

// 只回傳這個身分看得到的課程：工作者必須已報名該課程的班別。
async function readableCourse(ctx, courseId) {
  if (!validId(courseId)) return null;
  const base = `SELECT co.id, co.name, NULLIF((SELECT COALESCE(SUM(u.hours),0) FROM hr_tc_course_units u WHERE u.course_id=co.id),0)::int AS hours, c.name AS certification_name, COALESCE(ctr.display_name,'') AS center_name
    FROM hr_tc_courses co JOIN hr_tc_certifications c ON c.id=co.certification_id LEFT JOIN hr_members ctr ON ctr.id=co.center_id WHERE co.id=$1`;
  if (ctx.role === 'worker') {
    // 已繳費＝完整學習；部分繳費（partial）＝唯讀預覽（只回單元標題，見 GET）。
    // 寫入路徑（標記完成／測驗／活動）另外用 fullAccessCourse 擋預覽者。
    const row = (await query(`SELECT co.id, co.name, co.hours, c.name AS certification_name, COALESCE(ctr.display_name,'') AS center_name,
        (SELECT e.payment_status FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
          WHERE e.worker_id=$2 AND cl.course_id=co.id
          ORDER BY (e.payment_status='paid') DESC, e.id LIMIT 1) AS payment_status
      FROM hr_tc_courses co JOIN hr_tc_certifications c ON c.id=co.certification_id
      LEFT JOIN hr_members ctr ON ctr.id=co.center_id WHERE co.id=$1`, [courseId, ctx.workerId]))[0];
    if (!row || !['paid', 'partial'].includes(row.payment_status)) return null;
    return { ...row, preview: row.payment_status === 'partial' };
  }
  if (ctx.role === 'training_center') return (await query(`${base} AND co.center_id=$2`, [courseId, ctx.centerId]))[0] || null;
  return (await query(base, [courseId]))[0] || null;
}

// 寫入學習進度要完整開通：部分繳費預覽者不能標記完成、作答或記活動。
const fullAccessCourse = async (ctx, courseId) => {
  const course = await readableCourse(ctx, courseId);
  return course && !course.preview ? course : null;
};
const PREVIEW_MESSAGE = '你已部分繳費，目前只能預覽單元標題；補齊學費並經訓練中心確認後即可開始上課。';

// 已報名但學費還沒收到：不能上課，回應要告訴工作者原因（而不是「沒有報名」）。
const UNPAID_MESSAGE = '尚未收到學費，收到學費後才能開始上課。請聯絡訓練中心或 Kolecion。';
const unpaidEnrollment = async (ctx, courseId) => ctx.role === 'worker' && validId(courseId) && Boolean((await query(
  `SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=$1 AND cl.course_id=$2 LIMIT 1`, [ctx.workerId, courseId]))[0]);

const UNIT_COLUMNS = 'id, course_id, position, name, name_en, category, category_en, hours, topics, topics_en, examples, vocabulary, dialogue';
const completedIdsOf = async (ctx, courseId) => ctx.role !== 'worker' ? [] : (await query(
  `SELECT p.unit_id FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id WHERE p.worker_id=$1 AND u.course_id=$2`,
  [ctx.workerId, courseId])).map(row => Number(row.unit_id));

export async function GET(request) {
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  try {
    const params = new URL(request.url).searchParams;
    if (params.get('flashcards')) {
      if (ctx.role !== 'worker') return NextResponse.json({ cards: [], dueCount: 0 });
      const cards = await query(`SELECT card_id, status, interval_days, correct_streak, next_review_at FROM hr_flashcard_progress WHERE worker_id=$1`, [ctx.workerId]);
      const mapped = cards.map(row => ({ cardId: normalizeCardId(row.card_id), status: row.status, intervalDays: row.interval_days, correctStreak: row.correct_streak, nextReviewAt: row.next_review_at }));
      return NextResponse.json({ cards: mapped, dueCount: mapped.filter(card => card.nextReviewAt && new Date(card.nextReviewAt) <= new Date()).length });
    }
    if (params.get('streak')) {
      if (ctx.role !== 'worker') return NextResponse.json({ streak: 0, badges: [] });
      const [activity, unitsDone, cards, totals] = await Promise.all([
        query(`SELECT activity_date::text AS d FROM hr_learning_activity WHERE worker_id=$1
               UNION SELECT completed_at::date::text FROM hr_tc_unit_progress WHERE worker_id=$1
               UNION SELECT created_at::date::text FROM hr_tc_quiz_results WHERE worker_id=$1
               UNION SELECT updated_at::date::text FROM hr_flashcard_progress WHERE worker_id=$1`, [ctx.workerId]),
        query('SELECT COUNT(*)::int AS n FROM hr_tc_unit_progress WHERE worker_id=$1', [ctx.workerId]),
        query("SELECT COUNT(*) FILTER (WHERE status='known')::int AS known FROM hr_flashcard_progress WHERE worker_id=$1", [ctx.workerId]),
        query(`SELECT COUNT(DISTINCT u.id)::int AS n FROM hr_tc_course_units u JOIN hr_tc_classes cl ON cl.course_id=u.course_id
               JOIN hr_tc_enrollments e ON e.class_id=cl.id WHERE e.worker_id=$1 AND e.payment_status='paid'`, [ctx.workerId]),
      ]);
      const stats = { streak: learningStreak(activity.map(r => r.d)), completedUnits: unitsDone[0]?.n || 0,
        knownCards: cards[0]?.known || 0, totalUnits: totals[0]?.n || 0 };
      return NextResponse.json({ ...stats, badges: earnedBadges(stats) });
    }
    // 學員端配速與證據燈號（第二輪第 3 項）：逐筆報名回傳單元完成、測驗通過、
    // 出席與下一個未完成單元，今日任務逐門顯示距結訓／還差單元／每天幾個＋三指標。
    // 只回傳本人報名；未繳費也回（畫面顯示繳費提示、不給學習入口）。
    if (params.get('pace')) {
      if (ctx.role !== 'worker') return NextResponse.json({ enrollments: [] });
      const paceSql = withAttendance => `SELECT e.id AS enrollment_id, e.class_id, cl.course_id, e.payment_status,
          to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
          (SELECT COUNT(*)::int FROM hr_tc_course_units u WHERE u.course_id=cl.course_id) AS total_units,
          (SELECT COUNT(*)::int FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id
            WHERE p.worker_id=e.worker_id AND u.course_id=cl.course_id) AS done_units,
          (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q JOIN hr_tc_course_units u ON u.id=q.unit_id
            WHERE q.worker_id=e.worker_id AND u.course_id=cl.course_id) AS quiz_taken_units,
          (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q JOIN hr_tc_course_units u ON u.id=q.unit_id
            WHERE q.worker_id=e.worker_id AND q.passed AND u.course_id=cl.course_id) AS quiz_passed_units,
          ${withAttendance ? 'COALESCE(a.present,0)' : '0'}::int AS present, ${withAttendance ? 'COALESCE(a.absent,0)' : '0'}::int AS absent,
          ${withAttendance ? 'COALESCE(a.late,0)' : '0'}::int AS late, ${withAttendance ? 'COALESCE(a.leave,0)' : '0'}::int AS leave,
          (SELECT u.id FROM hr_tc_course_units u WHERE u.course_id=cl.course_id
            AND NOT EXISTS(SELECT 1 FROM hr_tc_unit_progress p WHERE p.worker_id=e.worker_id AND p.unit_id=u.id)
            ORDER BY u.position, u.id LIMIT 1) AS next_unit_id,
          (SELECT u.name FROM hr_tc_course_units u WHERE u.course_id=cl.course_id
            AND NOT EXISTS(SELECT 1 FROM hr_tc_unit_progress p WHERE p.worker_id=e.worker_id AND p.unit_id=u.id)
            ORDER BY u.position, u.id LIMIT 1) AS next_unit_name,
          (SELECT u.name_en FROM hr_tc_course_units u WHERE u.course_id=cl.course_id
            AND NOT EXISTS(SELECT 1 FROM hr_tc_unit_progress p WHERE p.worker_id=e.worker_id AND p.unit_id=u.id)
            ORDER BY u.position, u.id LIMIT 1) AS next_unit_name_en
        FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
        ${withAttendance ? `LEFT JOIN (SELECT class_id, worker_id,
            COUNT(*) FILTER (WHERE status='present') AS present,
            COUNT(*) FILTER (WHERE status='absent') AS absent,
            COUNT(*) FILTER (WHERE status='late') AS late,
            COUNT(*) FILTER (WHERE status='leave') AS leave
          FROM hr_tc_attendance WHERE worker_id=$1 AND confirm_status='confirmed' GROUP BY class_id, worker_id) a
          ON a.class_id=e.class_id AND a.worker_id=e.worker_id` : ''}
        WHERE e.worker_id=$1 ORDER BY e.id`;
      // 出席 confirm_status 是較新的欄位：pace 查詢因此失敗時退回不讀出席的版本，
      // 今日任務至少還看得到課程與進度，不要整段消失。
      let rows;
      const degraded = createDegradedTracker();
      try { rows = await query(paceSql(true), [ctx.workerId]); }
      catch (error) {
        // 降級現形（盲點 7）：出席欄位讀不到時 payload 帶 degraded，前端顯示橫幅，
        // 不要讓出席 0 冒充真的沒出席。
        logError('hr_learning_pace_degraded', error);
        degraded.mark('attendance', error);
        rows = await query(paceSql(false), [ctx.workerId]);
      }
      return NextResponse.json({ degraded: degraded.list(), enrollments: rows.map(row => ({
        enrollmentId: row.enrollment_id, classId: row.class_id, courseId: row.course_id,
        paymentStatus: row.payment_status, trainingEndDate: row.training_end_date,
        totalUnits: row.total_units, doneUnits: row.done_units,
        quizTakenUnits: row.quiz_taken_units, quizPassedUnits: row.quiz_passed_units,
        attendance: { present: row.present, absent: row.absent, late: row.late, leave: row.leave },
        nextUnit: row.next_unit_id ? { id: row.next_unit_id, name: row.next_unit_name, nameEn: row.next_unit_name_en } : null,
      })) });
    }
    // 學員自己的出席率與結業證書（第 16 項）：只回傳本人報名的班別，別人的一律不給。
    // 出席率只計已確認（第二輪第 15 項：自簽待確認不計，中心確認後才計）；
    // checkin 回傳今天能否自簽與今日紀錄狀態（伺服器台北日期判定）。
    if (params.get('attendance')) {
      if (ctx.role !== 'worker') return NextResponse.json({ enrollments: [] });
      const today = taipeiDate();
      const rows = await query(`SELECT e.id AS enrollment_id, e.class_id, cl.name AS class_name,
          to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
          to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date, cl.class_days,
          today_rec.status AS today_status, today_rec.source AS today_source,
          today_rec.confirm_status AS today_confirm_status,
          COALESCE(a.present,0)::int AS present, COALESCE(a.absent,0)::int AS absent,
          COALESCE(a.late,0)::int AS late, COALESCE(a.leave,0)::int AS leave,
          cert.certificate_no, cert.batch_certificate_no, cert.student_name, cert.course_name,
          cert.certification_name, cert.class_name, cert.center_name,
          to_char(cert.training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(cert.training_end_date,'YYYY-MM-DD') AS training_end_date, cert.issued_at
        FROM hr_tc_enrollments e
        LEFT JOIN (SELECT class_id, worker_id,
            COUNT(*) FILTER (WHERE status='present') AS present,
            COUNT(*) FILTER (WHERE status='absent') AS absent,
            COUNT(*) FILTER (WHERE status='late') AS late,
            COUNT(*) FILTER (WHERE status='leave') AS leave
          FROM hr_tc_attendance WHERE worker_id=$1 AND confirm_status='confirmed' GROUP BY class_id, worker_id) a
          ON a.class_id=e.class_id AND a.worker_id=e.worker_id
        LEFT JOIN hr_tc_classes cl ON cl.id=e.class_id
        LEFT JOIN hr_tc_attendance today_rec ON today_rec.class_id=e.class_id
          AND today_rec.worker_id=e.worker_id AND today_rec.session_date=$2::date
        LEFT JOIN hr_tc_completion_certificates cert ON cert.enrollment_id=e.id
        WHERE e.worker_id=$1 ORDER BY e.id`, [ctx.workerId, today]);
      return NextResponse.json({ enrollments: rows.map(row => {
        const existing = row.today_confirm_status
          ? { status: row.today_status, source: row.today_source, confirm_status: row.today_confirm_status } : null;
        const decision = selfCheckinDecision({ today, startDate: row.training_start_date,
          endDate: row.training_end_date, examDate: row.exam_date, classDays: row.class_days, existing });
        return {
        enrollmentId: row.enrollment_id, classId: row.class_id, className: row.class_name,
        attendance: { present: row.present, absent: row.absent, late: row.late, leave: row.leave },
        checkin: { today, canCheckIn: decision.ok, code: decision.ok ? 'open' : decision.code,
          status: existing?.status || null, source: existing?.source || null,
          confirmStatus: existing?.confirm_status || null },
        certificate: row.certificate_no ? {
          certificateNo: row.certificate_no, batchCertificateNo: row.batch_certificate_no || '',
          studentName: row.student_name, courseName: row.course_name, certificationName: row.certification_name,
          className: row.class_name, centerName: row.center_name,
          trainingStartDate: row.training_start_date, trainingEndDate: row.training_end_date, issuedAt: row.issued_at,
        } : null,
        };
      }) });
    }
    const courseId = params.get('courseId');
    const course = await readableCourse(ctx, courseId);
    if (!course) return (await unpaidEnrollment(ctx, courseId)) ? fail(UNPAID_MESSAGE, 402) : fail('找不到這門課程，或您沒有報名這門課程。', 404);
    if (course.preview) {
      // 部分繳費預覽：只給單元標題與分類，不給詞彙／例句／對話／影片內容。
      const units = await query(`SELECT id, course_id, position, name, name_en, category, category_en, hours
        FROM hr_tc_course_units WHERE course_id=$1 ORDER BY position, id`, [course.id]);
      return NextResponse.json({ course, units: units.map(unit => ({ ...unit, topics: '', topics_en: '', examples: '', vocabulary: '', dialogue: '' })),
        completedUnitIds: [], readOnly: true, preview: true });
    }
    const units = await query(`SELECT ${UNIT_COLUMNS} FROM hr_tc_course_units WHERE course_id=$1 ORDER BY position, id`, [course.id]);
    return NextResponse.json({ course, units, completedUnitIds: await completedIdsOf(ctx, course.id), readOnly: ctx.role !== 'worker' });
  } catch (error) {
    logError('hr_learning_read_failed', error);
    const { status, ...body } = errorEnvelope(error, { fallbackMessage: '無法讀取學習內容，請稍後再試。' });
    return NextResponse.json(body, { status });
  }
}

// 工作者標記單元「已讀完」或取消標記；或送出單元小測驗的成績（action: 'quiz'，每次作答記一筆，訓練中心可查看）。
export async function POST(request) {
  if (!requestIsSameOrigin(request)) return fail('Invalid origin', 403);
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  if (ctx.role !== 'worker') return fail('只有工作者可以記錄學習進度。', 403);
  let body;
  try { body = await request.json(); } catch { return fail('Invalid JSON'); }
  // 學員自簽（第二輪第 15 項）：只能簽自己（workerId 取登入身分、不接受指定他人）、
  // 只能簽今天（伺服器台北日期，忽略學員傳的日期，防補簽／預簽）、班別期間內、
  // 上課日（班別有設定才限）。自簽先 pending，中心確認後才計入出席率／證據；
  // 已有紀錄（中心已點名／待確認／被駁回）不覆寫。
  if (body?.action === 'self-checkin') {
    if (!validId(body?.classId)) return fail('資料格式不正確。');
    try {
      const today = taipeiDate();
      const row = (await query(`SELECT cl.id AS class_id, cl.name AS class_name, cl.class_days,
          to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
          to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date,
          w.name AS worker_name,
          rec.status AS rec_status, rec.source AS rec_source, rec.confirm_status AS rec_confirm_status
        FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
        JOIN hr_workers w ON w.id=e.worker_id
        LEFT JOIN hr_tc_attendance rec ON rec.class_id=cl.id AND rec.worker_id=e.worker_id
          AND rec.session_date=$3::date
        WHERE e.worker_id=$1 AND cl.id=$2`, [ctx.workerId, body.classId, today]))[0];
      if (!row) return fail('找不到這個班別，或您沒有報名這個班別。', 404);
      const existing = row.rec_confirm_status
        ? { status: row.rec_status, source: row.rec_source, confirm_status: row.rec_confirm_status } : null;
      const decision = selfCheckinDecision({ today, startDate: row.training_start_date,
        endDate: row.training_end_date, examDate: row.exam_date, classDays: row.class_days, existing });
      if (!decision.ok) {
        const messages = {
          outside_period: '今天不在班別期間內，不能簽到。',
          not_class_day: '今天不是上課日，不能簽到。',
          already_pending: '今天已簽到，等待訓練中心確認。',
          already_recorded: '今天的出席已由訓練中心記錄。',
          rejected: '今天的簽到已被訓練中心駁回，如有疑問請聯絡訓練中心。',
        };
        return fail(messages[decision.code] || '今天不能簽到。', 409);
      }
      const inserted = await pool.query(`INSERT INTO hr_tc_attendance
          (class_id, worker_id, session_date, status, source, confirm_status, recorded_by_member_id, recorded_by)
          VALUES($1,$2,$3,'present','self','pending',$4,$5)
          ON CONFLICT(class_id, worker_id, session_date) DO NOTHING`,
        [row.class_id, ctx.workerId, today, ctx.principal?.id || null, row.worker_name || '']);
      if (!inserted.rowCount) return fail('今天已簽到，等待訓練中心確認。', 409);
      return NextResponse.json({ ok: true, date: today, classId: row.class_id, confirmStatus: 'pending' });
    } catch (error) {
      logError('hr_self_checkin_failed', error);
      return fail('簽到失敗，請稍後再試。', 500);
    }
  }
  if (body?.action === 'flashcards' || body?.action === 'flashcard-import') {
    try {
      if (body.action === 'flashcard-import') {
        // localStorage 舊標記一次性匯入：DB 已有紀錄的不覆蓋。
        const marks = body.marks && typeof body.marks === 'object' ? Object.entries(body.marks).slice(0, 2000) : [];
        for (let [cardId, status] of marks) { cardId = normalizeCardId(cardId);
          if (!/^[A-Za-z0-9_-]{1,80}$/.test(cardId) || !['known','review'].includes(status)) continue;
          const sched = nextFlashcardSchedule(null, status === 'known' ? 'known' : 'review');
          await pool.query(`INSERT INTO hr_flashcard_progress(worker_id, card_id, status, interval_days, correct_streak, next_review_at)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(worker_id, card_id) DO NOTHING`,
            [ctx.workerId, cardId, sched.status, sched.intervalDays, sched.correctStreak, sched.nextReviewAt]);
        }
        return NextResponse.json({ ok: true });
      }
      const updates = Array.isArray(body.updates) ? body.updates.slice(0, 200) : [];
      const saved = [];
      for (const update of updates) {
        update.cardId = normalizeCardId(update?.cardId);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(update.cardId || ''))) continue;
        if (update.result === 'clear') {
          await pool.query('DELETE FROM hr_flashcard_progress WHERE worker_id=$1 AND card_id=$2', [ctx.workerId, update.cardId]);
          continue;
        }
        if (!['known','review','correct','wrong'].includes(update.result)) continue;
        const current = (await query('SELECT status, interval_days, correct_streak FROM hr_flashcard_progress WHERE worker_id=$1 AND card_id=$2', [ctx.workerId, update.cardId]))[0];
        const sched = nextFlashcardSchedule(current ? { status: current.status, intervalDays: current.interval_days, correctStreak: current.correct_streak } : null, update.result);
        await pool.query(`INSERT INTO hr_flashcard_progress(worker_id, card_id, status, interval_days, correct_streak, next_review_at, updated_at)
          VALUES($1,$2,$3,$4,$5,$6,NOW()) ON CONFLICT(worker_id, card_id) DO UPDATE SET status=EXCLUDED.status, interval_days=EXCLUDED.interval_days,
          correct_streak=EXCLUDED.correct_streak, next_review_at=EXCLUDED.next_review_at, updated_at=NOW()`,
          [ctx.workerId, update.cardId, sched.status, sched.intervalDays, sched.correctStreak, sched.nextReviewAt]);
        saved.push({ cardId: update.cardId, ...sched });
      }
      if (saved.length) await recordActivity(ctx.workerId, 'flashcard');
      return NextResponse.json({ ok: true, saved });
    } catch (error) {
      logError('hr_flashcard_write_failed', error);
      return fail('無法記錄字卡進度，請稍後再試。', 500);
    }
  }
  // 開啟單元/播放講解影片也算學習活動：學員有在學但還沒標記完成或做測驗時，
  // 訓練中心的「最近學習」與落後判定才不會誤判成沒在學習。不改變單元完成進度。
  if (body?.action === 'activity') {
    if (!validId(body?.unitId) || !['study', 'video'].includes(body?.kind)) return fail('資料格式不正確。');
    try {
      const unit = (await query('SELECT id, course_id FROM hr_tc_course_units WHERE id=$1', [body.unitId]))[0];
      if (!unit || !(await fullAccessCourse(ctx, unit.course_id))) return fail(PREVIEW_MESSAGE, 402);
      await recordActivity(ctx.workerId, body.kind, unit.id);
      return NextResponse.json({ ok: true });
    } catch (error) {
      logError('hr_learning_activity_failed', error);
      return fail('無法記錄學習活動，請稍後再試。', 500);
    }
  }
  const isQuiz = body?.action === 'quiz';
  const quiz = isQuiz ? quizResultOf(body) : null;
  if (!validId(body?.unitId) || (isQuiz ? !quiz : typeof body?.completed !== 'boolean')) return fail('資料格式不正確。');
  try {
    const unit = (await query('SELECT id, course_id, center_id, name, name_en, vocabulary FROM hr_tc_course_units WHERE id=$1', [body.unitId]))[0];
    // 單元所屬課程必須是這位工作者已報名的課程。
    if (unit && !(await fullAccessCourse(ctx, unit.course_id)) && (await unpaidEnrollment(ctx, unit.course_id))) {
      const readable = await readableCourse(ctx, unit.course_id);
      return fail(readable?.preview ? PREVIEW_MESSAGE : UNPAID_MESSAGE, 402);
    }
    if (!unit || !(await fullAccessCourse(ctx, unit.course_id))) return fail('找不到這個單元，或您沒有報名這門課程。', 404);
    if (isQuiz) {
      // 測驗成績冪等：同 Idempotency-Key 重送只記一筆、回第一次結果
      // （含派複習/通知等副作用不重跑）。沒帶 key 照常記錄（重考是合法的）。
      const idemResult = await withIdempotency(pool, {
        key: request.headers.get('idempotency-key'),
        actor: `worker:${ctx.workerId}`,
        route: 'POST /api/hr/learning:quiz',
        body,
      }, async () => {
      await pool.query('INSERT INTO hr_tc_quiz_results(worker_id, unit_id, correct, total, percent, passed) VALUES($1,$2,$3,$4,$5,$6)',
        [ctx.workerId, unit.id, quiz.correct, quiz.total, quiz.percent, quiz.passed]);
      await recordWorkerLog({ workerId: ctx.workerId, principal: ctx.principal, session: ctx.session, targetType: 'quiz', targetName: unit.name,
        entry: describeQuiz({ name: unit.name, nameEn: unit.name_en, correct: quiz.correct, total: quiz.total, passed: quiz.passed }) });
      await recordActivity(ctx.workerId, 'quiz', unit.id);
      // 測驗閉環（第 11 項）：不及格自動派該單元詞彙複習（字卡到期拉回 SRS），並通知訓練中心／老師。
      // 通知節流：同一學員同一單元 24 小時內只通知一次（連續重考不洗版）；派複習每次都拉回（冪等）。
      let reviewAssigned = 0;
      if (!quiz.passed) {
        try {
          reviewAssigned = await assignUnitVocabularyReview(pool, ctx.workerId, unit);
          const [stats] = await query(`SELECT COUNT(*)::int AS attempts,
              COUNT(*) FILTER (WHERE NOT passed AND created_at >= NOW() - INTERVAL '24 hours')::int AS recent_fails
            FROM hr_tc_quiz_results WHERE worker_id=$1 AND unit_id=$2`, [ctx.workerId, unit.id]);
          if ((stats?.recent_fails || 0) <= 1) {
            const [worker] = await query('SELECT name FROM hr_workers WHERE id=$1', [ctx.workerId]);
            await notifyTcQuizFailedToCenter({
              centerId: unit.center_id, workerName: worker?.name || '', unitName: unit.name,
              percent: quiz.percent, attempts: stats?.attempts || 1, reviewCount: reviewAssigned,
            });
          }
        } catch (error) { logError('hr_tc_quiz_review_failed', error); }
      }
      return { status: 200, body: { ok: true, quiz, reviewAssigned } };
      });
      return NextResponse.json(idemResult.body, { status: idemResult.status });
    }
    // 只有真的改變了進度才記一筆（重複按「已讀」不會重複記錄）。
    const changed = body.completed
      ? await pool.query('INSERT INTO hr_tc_unit_progress(worker_id, unit_id) VALUES($1,$2) ON CONFLICT(worker_id, unit_id) DO NOTHING', [ctx.workerId, unit.id])
      : await pool.query('DELETE FROM hr_tc_unit_progress WHERE worker_id=$1 AND unit_id=$2', [ctx.workerId, unit.id]);
    if (changed.rowCount && body.completed) await recordActivity(ctx.workerId, 'unit', unit.id);
    if (changed.rowCount) {
      await recordWorkerLog({ workerId: ctx.workerId, principal: ctx.principal, session: ctx.session, targetType: 'learning-unit', targetName: unit.name,
        entry: describeLearningUnit({ completed: body.completed, name: unit.name, nameEn: unit.name_en }) });
    }
    return NextResponse.json({ ok: true, completedUnitIds: await completedIdsOf(ctx, unit.course_id) });
  } catch (error) {
    logError('hr_learning_write_failed', error);
    return fail('無法記錄學習進度，請稍後再試。', 500);
  }
}

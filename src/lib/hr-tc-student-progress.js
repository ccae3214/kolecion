// 訓練中心「學員學習狀況與測驗成績」：把班別、報名名單、課程單元、學習進度與測驗紀錄整理成每個班別的學員清單。
// 純函式（不碰資料庫），方便測試；資料由 /api/hr/training-center 的 GET 提供。
import { learningProgress, QUIZ_PASS_PERCENT } from './hr-learning.js';
import { learningStreak, isLagging, taipeiDate } from './hr-learning-streak.js';
import { isPaid } from './hr-tc-payment.js';
import { learningEvidence, completionRisk, taipeiToday } from './hr-training-auto-status.js';
import { attendanceSummary } from './hr-tc-attendance.js';

const sum = (list, pick) => list.reduce((total, item) => total + (Number(pick(item)) || 0), 0);
const latestOf = values => values.filter(Boolean).reduce((best, value) => (!best || Date.parse(value) > Date.parse(best) ? value : best), null);

// 「一直考不過」門檻（可調）：同一個單元測驗至少作答 2 次、且從未通過。
export const QUIZ_STRUGGLING_MIN_ATTEMPTS = 2;

// 學習狀態：課程沒有單元 / 尚未開始 / 學習中 / 已完成（所有單元都讀完）。
export function learningStatus({ total, done, quiz, hasActivity = false }) {
  if (!total) return 'no_units';
  if (done >= total) return 'done';
  return done > 0 || quiz.taken > 0 || hasActivity ? 'learning' : 'not_started';
}

// progress：{ worker_id, unit_id, completed_at }；quizzes：每位工作者每個單元一列的彙總
// { worker_id, unit_id, attempts, best_percent, passed, last_percent, last_correct, last_total, last_at }。
// attendance（第 16 項）：每位學員在每個班別一列的出席彙總
// { class_id, worker_id, present, absent, late, leave, days }（days＝點名覆蓋天數）；
// 進行中的新班（已開課未結訓）完全沒點名會列 attendance_none 警告（第二輪第 11 項），
// 已結訓舊班沒紀錄維持不警告。
export function buildStudentProgress({ classes = [], enrollments = [], units = [], progress = [], quizzes = [], flashcards = [], activity = [], attendance = [], now = new Date() } = {}) {
  const attendanceOf = new Map((attendance || []).map(row => [`${Number(row.class_id)}:${Number(row.worker_id)}`, attendanceSummary(row)]));
  const unitsByCourse = new Map();
  for (const unit of units) {
    const key = Number(unit.course_id);
    if (!unitsByCourse.has(key)) unitsByCourse.set(key, []);
    unitsByCourse.get(key).push(unit);
  }
  const key = (workerId, unitId) => `${Number(workerId)}:${Number(unitId)}`;
  const completedAt = new Map(progress.map(row => [key(row.worker_id, row.unit_id), row.completed_at || true]));
  const quizOf = new Map(quizzes.map(row => [key(row.worker_id, row.unit_id), row]));
  const flashOf = new Map(flashcards.map(row => [Number(row.worker_id), row]));
  const activityOf = new Map();
  const latestActivityOf = new Map();
  for (const row of activity) {
    const k = Number(row.worker_id);
    if (!activityOf.has(k)) activityOf.set(k, []);
    activityOf.get(k).push(row.d);
    const at = row.updated_at || row.d;
    if (at && (!latestActivityOf.has(k) || Date.parse(at) > Date.parse(latestActivityOf.get(k).at))) latestActivityOf.set(k, { at, kind: row.kind || null, unitId: row.last_unit_id ? Number(row.last_unit_id) : null });
  }

  return classes.map(cls => {
    const courseUnits = unitsByCourse.get(Number(cls.course_id)) || [];
    const students = enrollments.filter(item => Number(item.class_id) === Number(cls.id)).map(item => {
      const rows = courseUnits.map(unit => {
        const done = completedAt.get(key(item.worker_id, unit.id));
        return { unit, completed: Boolean(done), completedAt: typeof done === 'string' ? done : null, quiz: quizOf.get(key(item.worker_id, unit.id)) || null };
      });
      const progressStat = learningProgress(courseUnits, rows.filter(row => row.completed).map(row => row.unit.id));
      const taken = rows.filter(row => row.quiz);
      const quiz = {
        taken: taken.length,
        passed: taken.filter(row => row.quiz.passed).length,
        attempts: sum(taken, row => row.quiz.attempts),
        // 平均：每個有測驗的單元取最佳一次成績再平均；還沒測驗過是 null。
        average: taken.length ? Math.round(sum(taken, row => row.quiz.best_percent) / taken.length) : null,
      };
      // 最近一次成績（不只最佳分）：所有單元中 last_at 最晚的一次，最後一次不及格不會被最佳分蓋掉。
      const lastRow = taken.reduce((best, row) => (!best || Date.parse(row.quiz.last_at || 0) > Date.parse(best.quiz.last_at || 0) ? row : best), null);
      const quizLast = lastRow ? {
        percent: lastRow.quiz.last_percent ?? null, correct: lastRow.quiz.last_correct ?? null, total: lastRow.quiz.last_total ?? null,
        at: lastRow.quiz.last_at || null, unitId: lastRow.unit.id, unitName: lastRow.unit.name || null, unitNameEn: lastRow.unit.name_en || null,
        passed: lastRow.quiz.last_percent != null && Number(lastRow.quiz.last_percent) >= QUIZ_PASS_PERCENT,
      } : null;
      // 一直考不過的單元：作答多次仍從未通過，中心要介入（派複習、通知老師）。
      const strugglingUnits = taken
        .filter(row => Number(row.quiz.attempts) >= QUIZ_STRUGGLING_MIN_ATTEMPTS && !row.quiz.passed)
        .map(row => ({
          unitId: row.unit.id, unitName: row.unit.name || null, unitNameEn: row.unit.name_en || null,
          attempts: Number(row.quiz.attempts) || 0, bestPercent: row.quiz.best_percent ?? null,
          lastPercent: row.quiz.last_percent ?? null, lastAt: row.quiz.last_at || null,
        }))
        .sort((a, b) => b.attempts - a.attempts);
      const flash = flashOf.get(Number(item.worker_id));
      const latest = latestActivityOf.get(Number(item.worker_id));
      // 開啟單元/看影片的活動也要算最近學習，否則有在學但未標記完成會被誤判落後。
      const lastActivity = latestOf([...rows.map(row => row.completedAt), ...taken.map(row => row.quiz.last_at), flash?.last_at, latest?.at]);
      const lastUnitRow = latest?.unitId ? rows.find(row => Number(row.unit.id) === latest.unitId) : null;
      // 落後判定排除未繳費與未開班者（他們是另一種問題，分開列，不要催錯對象）：
      // 未繳費還進不了學習頁，要催的是繳費；未開班還沒開始，不算落後。
      // 兩者都成立時歸未繳費（開課前本來就要先繳費）。lagging 只剩已繳費且已開班又久沒學習的人。
      const paid = isPaid(item);
      const startDate = cls.training_start_date instanceof Date ? taipeiDate(cls.training_start_date) : cls.training_start_date ? String(cls.training_start_date).slice(0, 10) : '';
      const classStarted = !startDate || startDate <= taipeiDate(now);
      const inactive = isLagging({ total: progressStat.total, done: progressStat.done, lastActivity }, now);
      const laggingBucket = !inactive ? null : !paid ? 'unpaid' : !classStarted ? 'class_not_started' : 'lagging';
      const attendanceStat = attendanceOf.get(`${Number(cls.id)}:${Number(item.worker_id)}`) || attendanceSummary();
      const endDate = cls.training_end_date instanceof Date ? taipeiDate(cls.training_end_date) : cls.training_end_date ? String(cls.training_end_date).slice(0, 10) : '';
      const examDate = cls.exam_date instanceof Date ? taipeiDate(cls.exam_date) : cls.exam_date ? String(cls.exam_date).slice(0, 10) : '';
      // 進行中的班（已開課、未結訓）應該已經開始點名；完全沒紀錄列警告，不讓「不點名」變成沒事。
      const attendanceExpected = classStarted && Boolean(endDate) && endDate >= taipeiDate(now);
      return {
        enrollmentId: item.id, workerId: item.worker_id, name: item.worker_name, units: rows, ...progressStat, quiz,
        quizLast, strugglingUnits,
        // 出席彙總（第 16 項）：percent 為 null 表示尚無出席紀錄。
        attendance: attendanceStat,
        // 結訓證據（只警告不擋結訓）與「誰會來不及」風險（剩餘完成率÷剩餘天數）。
        evidence: learningEvidence({
          totalUnits: progressStat.total, doneUnits: progressStat.done,
          quizTakenUnits: quiz.taken, quizPassedUnits: quiz.passed,
          attendanceSessions: attendanceStat.sessions, attendanceAttended: attendanceStat.attended,
          attendanceDays: attendanceStat.days, attendanceExpected,
        }),
        // 風險基準納入考證日（第二輪第 12 項）：有考證日以考證日為期限。
        risk: completionRisk({ percent: progressStat.percent, endDate, examDate, today: taipeiToday(now) }),
        flashcards: { known: flash?.known || 0, due: flash?.due || 0 },
        streak: learningStreak(activityOf.get(Number(item.worker_id)) || []),
        lastActivity,
        lastUnitName: lastUnitRow ? (lastUnitRow.unit.name || lastUnitRow.unit.name_en || null) : null,
        lastUnitNameEn: lastUnitRow ? (lastUnitRow.unit.name_en || null) : null,
        paid, classStarted, inactive, laggingBucket,
        lagging: laggingBucket === 'lagging',
        status: learningStatus({ total: progressStat.total, done: progressStat.done, quiz, hasActivity: Boolean(latest) }),
      };
    });
    return { cls, totalUnits: courseUnits.length, students };
  });
}

// 結訓例外清單：證據未達標、且 30 天內到期限（考證日或結訓日）的學員，
// 依「每天至少要推進的完成率」由大到小排序（最來不及的在最前）。
// 第二輪第 11 項：結訓日已過自動移出（例外清單不再永久累積已結訓者，變成噪音）；
// 放行紀錄與證據快照仍保留在資料庫可查。overrides：已確認放行的 enrollmentId 集合
// （Set 或陣列），放行者仍列出但標記 overridden，中心看得到紀錄。
export function completionExceptions(groups = [], { overrides = [], withinDays = 30, today = taipeiToday() } = {}) {
  const released = new Set([...overrides].map(Number));
  const classEnd = cls => {
    const raw = cls?.training_end_date;
    return raw instanceof Date ? taipeiDate(raw) : raw ? String(raw).slice(0, 10) : '';
  };
  return (groups || [])
    .filter(group => { const end = classEnd(group.cls); return !end || end >= today; })
    .flatMap(group => group.students
      .filter(student => student.evidence && !student.evidence.met
        && student.risk && student.risk.daysLeft !== null && student.risk.daysLeft >= 0 && student.risk.daysLeft <= withinDays)
      .map(student => ({ ...student, cls: group.cls, overridden: released.has(Number(student.enrollmentId)) })))
    .sort((a, b) => (b.risk.requiredPerDay ?? -1) - (a.risk.requiredPerDay ?? -1));
}

// 「一直考不過」清單：跨班別攤平，作答次數多的排前面。
export function strugglingStudents(groups = []) {
  return (groups || [])
    .flatMap(group => group.students
      .filter(student => student.strugglingUnits?.length)
      .map(student => ({ ...student, cls: group.cls })))
    .sort((a, b) => (b.strugglingUnits[0]?.attempts || 0) - (a.strugglingUnits[0]?.attempts || 0));
}

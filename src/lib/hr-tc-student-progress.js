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

// progress：{ worker_id, unit_id, completed_at }；quizzes：每位工人每個單元一列的彙總
// { worker_id, unit_id, attempts, best_percent, passed, last_percent, last_correct, last_total, last_at }。
// attendance（第 16 項）：每位學員在每個班別一列的出席彙總
// { class_id, worker_id, present, absent, late, leave }；沒給或沒紀錄＝出席率 null、不警告。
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
        }),
        risk: completionRisk({ percent: progressStat.percent, endDate: cls.training_end_date, today: taipeiToday(now) }),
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

// 結訓例外清單：證據未達標、且已結訓（結訓日已過）或 30 天內結訓的學員，
// 依「每天至少要推進的完成率」由大到小排序（最來不及的在最前）。
// overrides：已確認放行的 enrollmentId 集合（Set 或陣列），放行者仍列出但標記 overridden，中心看得到紀錄。
export function completionExceptions(groups = [], { overrides = [], withinDays = 30 } = {}) {
  const released = new Set([...overrides].map(Number));
  return (groups || [])
    .flatMap(group => group.students
      .filter(student => student.evidence && !student.evidence.met
        && student.risk && student.risk.daysLeft !== null && student.risk.daysLeft <= withinDays)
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

// 訓練中心工作者名單的「訓練狀態」自動判斷（純函式，不依賴資料庫，方便用 node 測試）。
//   沒有報名任何班別 → 沿用手動更新的狀態（「更新狀態」下拉選單）
//   已報名班別       → 訓練中
//   報名班別的訓練結束日都已過 → 結訓（未取證）
//   取得證照（報名班別的證照批次已發證，或工作者上傳的證照文件已核准） → 結訓已取證
// 工作者上傳的證照文件要有報名班別才算，避免把工作者在報名前就有的舊證照當成這次訓練的取證。
//
// 結訓證據（第 7 項）：結訓／取證推導同時看學習證據（單元完成率＋測驗通過率），
// 但只做風險顯示與例外清單，不自動硬擋結訓——未達標者標示警告，中心可確認放行並記錄
// （放行紀錄見 hr_tc_completion_overrides）。門檻是合理預設常數，要調整改這裡即可，
// 之後若要做成中心可設定，再把常數換成設定讀取、函式介面不變。

export const TRAINING_STATUS_RANK = { not_scheduled: 0, scheduled: 1, in_progress: 2, completed: 3, certified: 4 };

// 結訓證據門檻（可調）：單元完成率至少 80%，測驗通過單元占「全部單元」至少 60%
// （第二輪第 11 項：分母改全部單元，考 1 個單元通過不再是 100%），出席率至少 80%。
// 課程沒有單元時不要求單元／測驗證據；已結訓的舊班別沒有出席紀錄不要求出席證據
// （舊資料相容），但進行中的新班已開課卻完全沒點名要警告（attendance_none）。
export const COMPLETION_EVIDENCE_THRESHOLDS = { minUnitPercent: 80, minQuizPassPercent: 60, minAttendancePercent: 80 };

// 台灣時間的今天（YYYY-MM-DD）。
export function taipeiToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// 學習證據是否達標。輸入可為 { totalUnits, doneUnits, quizTakenUnits, quizPassedUnits,
// attendanceSessions, attendanceAttended, attendanceDays, attendanceExpected } 或 SQL 聚合的
// snake_case 同名字段（attendance_sessions／attendance_attended／attendance_days／
// attendance_expected；出席率分母不含請假，見 hr-tc-attendance）。
// quizPassPercent 分母是全部單元（第二輪第 11 項）；quizCoveragePercent 是已作答覆蓋率，
// 兩者並列顯示，考 1 個單元通過不會再看起來像 100% 達標。
// attendanceExpected=true（班別進行中、已開課未結訓）且完全沒有點名紀錄 → attendance_none 警告；
// 已結訓舊班不帶這個旗標，維持不警告。回傳 reasons 原因代碼：'unit_completion'、'quiz_none'、
// 'quiz_pass'、'attendance'、'attendance_none'。
export function learningEvidence(input = {}, thresholds = COMPLETION_EVIDENCE_THRESHOLDS) {
  const total = Number(input.totalUnits ?? input.total_units) || 0;
  const done = Number(input.doneUnits ?? input.done_units) || 0;
  const taken = Number(input.quizTakenUnits ?? input.quiz_taken_units) || 0;
  const passed = Number(input.quizPassedUnits ?? input.quiz_passed_units) || 0;
  const sessions = Number(input.attendanceSessions ?? input.attendance_sessions) || 0;
  const attended = Number(input.attendanceAttended ?? input.attendance_attended) || 0;
  const attendanceDays = Number(input.attendanceDays ?? input.attendance_days) || 0;
  const attendanceExpected = Boolean(input.attendanceExpected ?? input.attendance_expected);
  const unitPercent = total ? Math.round((done / total) * 100) : null;
  const quizPassPercent = total ? Math.round((passed / total) * 100) : null;
  const quizCoveragePercent = total ? Math.round((taken / total) * 100) : null;
  const attendancePercent = sessions ? Math.round((attended / sessions) * 100) : null;
  const reasons = [];
  if (total) {
    if (unitPercent < thresholds.minUnitPercent) reasons.push('unit_completion');
    if (!taken) reasons.push('quiz_none');
    else if (quizPassPercent < thresholds.minQuizPassPercent) reasons.push('quiz_pass');
  }
  if (sessions && attendancePercent < (thresholds.minAttendancePercent ?? 80)) reasons.push('attendance');
  else if (!sessions && attendanceExpected) reasons.push('attendance_none');
  return { unitPercent, quizPassPercent, quizCoveragePercent, attendancePercent, attendanceDays, met: reasons.length === 0, reasons };
}

const DAY_MS = 86400000;
const dayDiff = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

// 「誰會來不及」風險：剩餘完成率 ÷ 剩餘天數 = 每天至少要推進的完成率（requiredPerDay），
// 數字越大越來不及，例外清單依它由大到小排序。已完成（100%）風險最低；
// 期限已過還沒完成 requiredPerDay 為 Infinity（排最前面）；沒有期限無法判斷（unknown）。
// 第二輪第 12 項：考證日納入風險基準——有考證日以考證日為真正期限（學習要在考證前完成），
// 沒有才用結訓日；回傳 deadline 與 basis（'exam'／'end'）讓畫面標明用哪個日期算。
export function completionRisk({ percent = 0, endDate = '', examDate = '', today = taipeiToday() } = {}) {
  const done = Math.min(100, Math.max(0, Number(percent) || 0));
  const remainingPercent = 100 - done;
  const exam = String(examDate || '').slice(0, 10);
  const end = String(endDate || '').slice(0, 10);
  const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const deadline = valid(exam) ? exam : valid(end) ? end : '';
  const basis = valid(exam) ? 'exam' : valid(end) ? 'end' : '';
  if (!deadline) {
    return { daysLeft: null, remainingPercent, requiredPerDay: null, level: remainingPercent === 0 ? 'done' : 'unknown', deadline: '', basis };
  }
  const daysLeft = dayDiff(today, deadline);
  if (remainingPercent === 0) return { daysLeft, remainingPercent, requiredPerDay: 0, level: 'done', deadline, basis };
  if (daysLeft <= 0) return { daysLeft, remainingPercent, requiredPerDay: Infinity, level: 'overdue', deadline, basis };
  const requiredPerDay = Math.round((remainingPercent / daysLeft) * 10) / 10;
  // 每天要推進超過 10% 完成率（約 2-3 個單元）算高風險；5% 以上中風險。
  const level = requiredPerDay > 10 ? 'high' : requiredPerDay > 5 ? 'medium' : 'low';
  return { daysLeft, remainingPercent, requiredPerDay, level, deadline, basis };
}

// 學員端配速（第二輪第 3 項）：距結訓幾天、還差幾個單元、每天至少完成幾個，
// 與中心端 completionRisk 同一分母（剩餘天數＝結訓日－今天），學員看到的數字
// 和中心看到的風險一致。結訓日已過還沒完成：unitsPerDay＝全部剩餘（今天就要補完），
// overdue=true。沒有結訓日 daysLeft／unitsPerDay 為 null（不編造）。
export function studentPace({ totalUnits = 0, doneUnits = 0, endDate = '', today = taipeiToday() } = {}) {
  const total = Math.max(0, Number(totalUnits) || 0);
  const done = Math.min(total, Math.max(0, Number(doneUnits) || 0));
  const remainingUnits = total - done;
  const end = String(endDate || '').slice(0, 10);
  const daysLeft = /^\d{4}-\d{2}-\d{2}$/.test(end) ? dayDiff(today, end) : null;
  const unitsPerDay = remainingUnits === 0 ? 0
    : daysLeft === null ? null
    : daysLeft <= 0 ? remainingUnits
    : Math.ceil(remainingUnits / daysLeft);
  return { totalUnits: total, doneUnits: done, remainingUnits, daysLeft, unitsPerDay,
    overdue: daysLeft !== null && daysLeft < 0 && remainingUnits > 0, done: remainingUnits === 0 };
}

// classes: [{ end, issued }]（end：訓練結束日 YYYY-MM-DD；issued：該班別有證照批次已發證且此人在名單內未被標未過）
// evidence（可選）：learningEvidence 的輸入或結果；有給才回傳 evidenceMet／evidenceWarning，
// 狀態本身不因證據未達標而被擋下（只警告，中心確認放行）。
// 回傳 { status, auto }：auto 為 true 表示由報名資料自動判斷。
export function deriveTrainingStatus({ manualStatus, classes, certificateApproved, today, evidence }) {
  const manual = TRAINING_STATUS_RANK[manualStatus] === undefined ? 'not_scheduled' : manualStatus;
  const list = Array.isArray(classes) ? classes : [];
  let result;
  if (!list.length) result = { status: manual, auto: false };
  else if (list.some(item => item.issued) || certificateApproved) result = { status: 'certified', auto: true };
  else {
    const finished = list.every(item => item.end && String(item.end).slice(0, 10) < today);
    result = { status: finished ? 'completed' : 'in_progress', auto: true };
  }
  if (evidence === undefined || evidence === null) return result;
  const judged = typeof evidence.met === 'boolean' ? evidence : learningEvidence(evidence);
  const evidenceWarning = ['completed', 'certified'].includes(result.status) && !judged.met;
  return { ...result, evidenceMet: judged.met, evidenceReasons: judged.reasons, evidenceWarning };
}

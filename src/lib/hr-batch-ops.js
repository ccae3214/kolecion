// 批次與推進（第四輪第 10 項）的純函式：面試撞期、跨案件批次步驟驗證、
// 實際入境後自動建立的在台待辦、停滯推播節奏。不碰資料庫，可單獨測試。

// 面試撞期：同一位工作者（或同一需求單）已有相近時間的面試。
// existing：[{ candidateId, workerId, interviewAt }]；回傳撞期的那一筆或 null。
export const INTERVIEW_CONFLICT_MINUTES = 60;
export function interviewConflict(existing = [], { candidateId, workerId, interviewAt, windowMinutes = INTERVIEW_CONFLICT_MINUTES } = {}) {
  const at = Date.parse(interviewAt || '');
  if (!Number.isFinite(at)) return null;
  const windowMs = windowMinutes * 60 * 1000;
  return (existing || []).find(row => row
    && Number(row.candidateId ?? row.candidate_id ?? row.id) !== Number(candidateId)
    && Number(row.workerId ?? row.worker_id) === Number(workerId)
    && Number.isFinite(Date.parse(row.interviewAt ?? row.interview_at ?? ''))
    && Math.abs(Date.parse(row.interviewAt ?? row.interview_at) - at) < windowMs) || null;
}

// 跨案件批次步驟（整班 OEC／整批入境登錄）：同一 stepKey＋日期套多個案件。
// 回傳 { error } 或 { caseIds, stepKey, startedOn, completedOn }。
export const BATCH_STEP_KEYS = ['oec', 'visa', 'pdos', 'ticket', 'expected_entry', 'actual_entry'];
export function validateBatchSteps(body = {}, allowedKeys = BATCH_STEP_KEYS) {
  const caseIds = [...new Set((Array.isArray(body.caseIds) ? body.caseIds : []).map(Number))]
    .filter(id => Number.isSafeInteger(id) && id > 0);
  const stepKey = String(body.stepKey || '').trim();
  const dateOk = value => !value || /^\d{4}-\d{2}-\d{2}$/.test(String(value));
  if (!caseIds.length || caseIds.length > 100) return { error: '請選擇 1 到 100 件案件。' };
  if (!allowedKeys.includes(stepKey)) return { error: '此步驟不支援跨案件批次套用。' };
  if (!dateOk(body.startedOn) || !dateOk(body.completedOn)) return { error: '日期格式不正確。' };
  if (!body.startedOn && !body.completedOn) return { error: '請填寫開始或完成日期。' };
  return {
    caseIds, stepKey,
    startedOn: body.startedOn || null, completedOn: body.completedOn || null,
    note: String(body.note || '').trim().slice(0, 1000),
  };
}

// 實際入境登錄後自動建立的在台待辦（期限依法定天數，見 hr-post-arrival.js）。
export function postArrivalTasks(actualEntryOn) {
  const base = Date.parse(`${actualEntryOn || ''}T00:00:00Z`);
  if (!Number.isFinite(base)) return [];
  const addDays = days => new Date(base + days * 86400000).toISOString().slice(0, 10);
  const addWorkingDays = days => {
    let cursor = base, left = days;
    while (left > 0) {
      cursor += 86400000;
      const weekday = new Date(cursor).getUTCDay();
      if (weekday !== 0 && weekday !== 6) left -= 1;
    }
    return new Date(cursor).toISOString().slice(0, 10);
  };
  return [
    { title: '入國通報（入境後 3 日內）', category: 'other', dueDate: addDays(3) },
    { title: '入國健檢（入境後 3 個工作日內）', category: 'other', dueDate: addWorkingDays(3) },
    { title: '聘僱許可申請（入境後 15 日內）', category: 'other', dueDate: addDays(15) },
    { title: '居留證申請（入境後 30 日內）', category: 'other', dueDate: addDays(30) },
  ];
}

// 停滯推播節奏：停滯達門檻才推，同一項目冷卻期內不重推（避免洗版）。
export const STALLED_PUSH_MIN_DAYS = 3;
export const STALLED_PUSH_COOLDOWN_DAYS = 7;
export function stalledPushDue({ days, lastPushedAt = null, now = Date.now() } = {}) {
  if (!Number.isFinite(days) || days < STALLED_PUSH_MIN_DAYS) return false;
  if (!lastPushedAt) return true;
  const last = Date.parse(lastPushedAt);
  return !Number.isFinite(last) || now - last >= STALLED_PUSH_COOLDOWN_DAYS * 86400000;
}

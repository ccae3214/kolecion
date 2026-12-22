// 訓練中心第二輪第 7–10 項的純函式：自動催排程分階、手動催冷卻、催促效果、
// 今天頁去重待辦、批次記收費／批次結果的輸入整理。不碰資料庫，後端、畫面與測試共用。

const DAY_MS = 86400000;
const timeOf = value => {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
};
export const daysBetweenDates = (from, to) => {
  const a = timeOf(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = timeOf(`${String(to).slice(0, 10)}T00:00:00Z`);
  return a === null || b === null ? null : Math.round((b - a) / DAY_MS);
};

// ---- 第 7 項：手動催冷卻（同人同 kind 24 小時內擋下，不連點連發）----
export const NUDGE_COOLDOWN_HOURS = 24;
export function nudgeCooldown({ lastAt, now = new Date() } = {}) {
  const last = timeOf(lastAt);
  if (last === null) return { blocked: false, retryAfterHours: 0 };
  const elapsedHours = (now.getTime() - last) / 3600000;
  if (elapsedHours >= NUDGE_COOLDOWN_HOURS) return { blocked: false, retryAfterHours: 0 };
  return { blocked: true, retryAfterHours: Math.max(1, Math.ceil(NUDGE_COOLDOWN_HOURS - elapsedHours)) };
}

// ---- 第 7 項：落後自動催分階 ----
// 落後（久沒學習）7 天自動催學員 → 14 天再催＋通知中心 → 21 天升級仲介（＋中心），
// 之後不再自動催學員（真人介入），避免騷擾。inactiveDays 是距上次學習（或開課）的天數。
export const LAGGING_AUTO_PHASES = [
  { phase: 'lagging-7d', minDays: 7, notifyStudent: true, notifyCenter: false, notifyAgency: false },
  { phase: 'lagging-14d', minDays: 14, notifyStudent: true, notifyCenter: true, notifyAgency: false },
  { phase: 'lagging-21d', minDays: 21, notifyStudent: false, notifyCenter: true, notifyAgency: true },
];
export function laggingAutoPhase(inactiveDays) {
  if (!Number.isFinite(inactiveDays)) return null;
  return [...LAGGING_AUTO_PHASES].reverse().find(item => inactiveDays >= item.minDays) || null;
}

// ---- 第 7 項：催繳自動排程（開課前／後各階段只催一次，claim 防重複）----
// daysToStart = 開課日 − 今天（正數＝還沒開課）。階段以「已到期最高階段」判定，
// 排程漏跑一天也不會跳過；每個階段在提醒紀錄表 claim 一次就不重發。
export const TUITION_AUTO_PHASES = [
  { phase: 'tuition-7d-before', due: days => days <= 7 && days > 1 },
  { phase: 'tuition-1d-before', due: days => days <= 1 && days >= 0 },
  { phase: 'tuition-started', due: days => days < 0 && days >= -6 },
  { phase: 'tuition-7d-after', due: days => days <= -7 },
];
export function tuitionAutoPhase(daysToStart) {
  if (!Number.isFinite(daysToStart)) return null;
  return TUITION_AUTO_PHASES.find(item => item.due(daysToStart))?.phase || null;
}
// 自動催的頻率上限：同 kind 最近一次催促（手動或自動）未滿間隔就不自動催，
// 等下一次排程再看（階段 claim 尚未被拿走，不會漏掉）。
export const AUTO_NUDGE_MIN_GAP_DAYS = { lagging: 6, tuition: 3 };
export function autoNudgeTooSoon({ kind, lastAt, now = new Date() } = {}) {
  const last = timeOf(lastAt);
  if (last === null) return false;
  const gapDays = AUTO_NUDGE_MIN_GAP_DAYS[kind] ?? 3;
  return now.getTime() - last < gapDays * DAY_MS;
}

// ---- 第 7 項：催促效果標記 ----
// 以「有送達的催促」為準：催後有學習活動＝已學習；催後 48 小時仍無活動＝仍無活動；
// 送達催促 ≥2 次且仍無活動＝需真人介入。沒送達（無帳號）不算催過、不進需真人清單。
export const NUDGE_EFFECT_WINDOW_HOURS = 48;
export function nudgeEffect({ deliveredCount = 0, lastDeliveredAt = null, lastActivityAt = null, now = new Date() } = {}) {
  const lastNudge = timeOf(lastDeliveredAt);
  if (!deliveredCount || lastNudge === null) return { state: null, needsHuman: false };
  const lastActivity = timeOf(lastActivityAt);
  if (lastActivity !== null && lastActivity > lastNudge) return { state: 'studied-after', needsHuman: false };
  const waitedHours = (now.getTime() - lastNudge) / 3600000;
  if (waitedHours < NUDGE_EFFECT_WINDOW_HOURS) return { state: 'waiting', needsHuman: false };
  return { state: 'no-activity', needsHuman: deliveredCount >= 2 };
}

// ---- 第 8 項：今天頁去重待辦 ----
// 每位學員一列、多個標籤、一鍵動作；同一人跨班別／跨面板只出現一次。
// rows: [{ workerId, name, enrollmentId, classId, className, tags: [{ kind, overdue?, detail? }] }]
// tag kind: payment-reported（待確認繳費）/ needs-human / lagging / unpaid / consent /
// documents / exception / struggling / certificate（證書待發）/ enrollment-request（意願待核准）
// 排序：逾期標籤在前，其次依標籤嚴重度與標籤數。數字口徑：counts 以「人」計（去重後），
// tagCounts 以標籤計，畫面兩者都標明，不再出現同頁數字對不起來。
export const TODO_TAG_PRIORITY = {
  'payment-reported': 0, 'enrollment-request': 1, 'needs-human': 2, 'deadline-chain': 3, lagging: 4,
  unpaid: 5, consent: 6, documents: 7, exception: 8, struggling: 9, certificate: 10,
};
export function buildTodayTodos(rows = []) {
  const byWorker = new Map();
  for (const row of rows || []) {
    if (!row || row.workerId === undefined || row.workerId === null) continue;
    const key = Number(row.workerId);
    if (!byWorker.has(key)) {
      byWorker.set(key, { workerId: key, name: row.name || '', enrollments: [], tags: [], seenTags: new Set() });
    }
    const person = byWorker.get(key);
    if (row.enrollmentId && !person.enrollments.some(item => Number(item.enrollmentId) === Number(row.enrollmentId))) {
      person.enrollments.push({ enrollmentId: row.enrollmentId, classId: row.classId, className: row.className || '' });
    }
    for (const tag of row.tags || []) {
      if (!tag?.kind) continue;
      const tagKey = `${tag.kind}:${row.enrollmentId || row.classId || ''}`;
      if (person.seenTags.has(tagKey)) continue;
      person.seenTags.add(tagKey);
      person.tags.push({ ...tag, enrollmentId: row.enrollmentId || null, classId: row.classId || null, className: row.className || '' });
    }
  }
  const people = [...byWorker.values()]
    .filter(person => person.tags.length)
    .map(person => {
      const tags = [...person.tags].sort((a, b) =>
        Number(Boolean(b.overdue)) - Number(Boolean(a.overdue))
        || (TODO_TAG_PRIORITY[a.kind] ?? 99) - (TODO_TAG_PRIORITY[b.kind] ?? 99));
      return {
        workerId: person.workerId, name: person.name, enrollments: person.enrollments, tags,
        overdue: tags.some(tag => tag.overdue),
        topPriority: Math.min(...tags.map(tag => TODO_TAG_PRIORITY[tag.kind] ?? 99)),
      };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue)
      || a.topPriority - b.topPriority || b.tags.length - a.tags.length
      || String(a.name).localeCompare(String(b.name)));
  const tagCounts = {};
  for (const person of people) for (const tag of person.tags) tagCounts[tag.kind] = (tagCounts[tag.kind] || 0) + 1;
  return { people, peopleCount: people.length, tagCounts };
}

// 班別進度「已取證 x/y」：y 是該班報名人數，x 是個人取證紀錄 obtained 的不重複學員數；
// 一人取證不再讓全班顯示「已取證」。
export function classCertifiedProgress({ enrolledWorkerIds = [], obtainedWorkerIds = [] } = {}) {
  const enrolled = new Set((enrolledWorkerIds || []).map(Number));
  const obtained = new Set((obtainedWorkerIds || []).map(Number).filter(id => enrolled.has(id)));
  return { obtained: obtained.size, total: enrolled.size };
}

// ---- 第 10 項：批次記收費輸入 ----
// body: { items: [{ enrollmentId, amountPaid?, method?, paidDate?, note? }] }（金額省略＝課程費用）
// 回傳整理後的 items 或 { error }；人數上限防呆，實際歸屬與金額驗證由後端逐筆做。
export const BULK_MAX_ITEMS = 200;
export function bulkPaymentItemsOf(body) {
  const items = body?.items;
  if (!Array.isArray(items) || !items.length) return { error: '請勾選要記收費的學員。' };
  if (items.length > BULK_MAX_ITEMS) return { error: `一次最多處理 ${BULK_MAX_ITEMS} 位學員。` };
  const seen = new Set();
  const cleaned = [];
  for (const item of items) {
    const enrollmentId = Number(item?.enrollmentId);
    if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) return { error: '學員資料格式不正確。' };
    if (seen.has(enrollmentId)) continue;
    seen.add(enrollmentId);
    cleaned.push({ enrollmentId, amountPaid: item.amountPaid, method: item.method, paidDate: item.paidDate, note: item.note });
  }
  return { items: cleaned };
}

// ---- 第 10 項：批次結果整表儲存 ----
// body: { batchId, allPassed?: true, results: [{ workerId, result, certificateNo?, note? }] }
// 「全部通過＋改例外」：allPassed 時名單全員先設 passed，results 只帶例外（未過／待確認／證號）。
// rosterWorkerIds 是該批次名單（或舊批次全班）；不在名單內的人整批拒絕，不部分儲存。
export function batchResultsOf(body, rosterWorkerIds = []) {
  const roster = [...new Set((rosterWorkerIds || []).map(Number))];
  if (!roster.length) return { error: '這個批次名單目前沒有學員。' };
  const rosterSet = new Set(roster);
  const byWorker = new Map(roster.map(id => [id, { workerId: id, result: body?.allPassed ? 'passed' : null, certificateNo: undefined, note: undefined }]));
  const results = body?.results === undefined ? [] : body.results;
  if (!Array.isArray(results)) return { error: '批次結果格式不正確。' };
  for (const item of results) {
    const workerId = Number(item?.workerId);
    if (!rosterSet.has(workerId)) return { error: '批次結果只能包含這個批次名單內的學員，整批未儲存。' };
    if (item.result !== undefined && !['pending', 'passed', 'failed'].includes(item.result)) return { error: '考證結果不正確。' };
    const entry = byWorker.get(workerId);
    if (item.result !== undefined) entry.result = item.result;
    if (item.certificateNo !== undefined) entry.certificateNo = String(item.certificateNo || '').trim().slice(0, 80);
    if (item.note !== undefined) entry.note = String(item.note || '').trim().slice(0, 300);
  }
  const entries = [...byWorker.values()].filter(entry => entry.result !== null || entry.certificateNo !== undefined || entry.note !== undefined);
  if (!entries.length) return { error: '沒有要儲存的批次結果。' };
  return { entries: entries.map(entry => ({ ...entry, result: entry.result || 'pending' })) };
}

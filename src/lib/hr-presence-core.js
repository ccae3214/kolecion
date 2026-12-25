// 線上會員 presence（目前狀態，不是行為歷史）：純函式，前後端與 node:test 共用。
// 隱私邊界：只保存「現在在哪個區段」的友善標籤與遮罩後路徑；
// 不保存 query/hash、輸入或訊息內容、IP、完整 user-agent，路徑中的 ID 一律遮罩。

export const PRESENCE_HEARTBEAT_SECONDS = 45;
export const PRESENCE_ONLINE_WINDOW_SECONDS = 90;

const SECTION_LABELS = [
  [/^\/(?:hr)?\/?$/, '/hr', '工作起點', 'Home'],
  [/^\/hr\/matching\/new$/, '/hr/matching/new', '新增需求單', 'New job order'],
  [/^\/hr\/matching\/pick(?:\/[^/]+)?$/, '/hr/matching/pick', '需求單挑選', 'Picking workers'],
  [/^\/hr\/matching$/, '/hr/matching', '需求與配對', 'Matching'],
  [/^\/hr\/records$/, '/hr/records', '機構／雇主資料', 'Records'],
  [/^\/hr\/documents$/, '/hr/documents', '文件', 'Documents'],
  [/^\/hr\/process$/, '/hr/process', '來台程序', 'Process'],
  [/^\/hr\/training$/, '/hr/training', '訓練課程', 'Training'],
  [/^\/hr\/chat$/, '/hr/chat', '聊天', 'Chat'],
  [/^\/hr\/audit-log$/, '/hr/audit-log', '操作紀錄', 'Activity log'],
  [/^\/hr\/activity$/, '/hr/activity', '操作紀錄', 'Activity'],
  [/^\/hr\/profile$/, '/hr/profile', '我的資料', 'Profile'],
  [/^\/hr\/more$/, '/hr/more', '更多', 'More'],
  [/^\/hr\/workers(?:\/[^/]+)?$/, '/hr/workers', '工作者資料', 'Worker profile'],
  [/^\/hr\/employers(?:\/[^/]+)?$/, '/hr/employers', '雇主資料', 'Employer profile'],
  [/^\/privacy$/, '/privacy', '隱私權政策', 'Privacy policy'],
];

// 把瀏覽器回報的 pathname 收斂成可保存的區段：去 query/hash、ID 遮罩、
// 認不得的路徑只留 /hr（不保存原始路徑，避免把識別碼或內容寫進 presence）。
export function sanitizePresenceActivity(input) {
  let pathname = String(input || '').split(/[?#]/)[0].trim();
  try { pathname = decodeURIComponent(pathname); } catch { /* 壞編碼就用原字串比對，比不到走預設 */ }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  pathname = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  for (const [pattern, path, labelZh, labelEn] of SECTION_LABELS) {
    if (pattern.test(pathname)) return { path, labelZh, labelEn };
  }
  if (pathname === '/hr' || pathname.startsWith('/hr/')) {
    return { path: '/hr', labelZh: '會員工作區', labelEn: 'Member workspace' };
  }
  return { path: '/', labelZh: '網站首頁', labelEn: 'Home' };
}

export function isPresenceOnline(lastSeenAt, now = Date.now(), windowSeconds = PRESENCE_ONLINE_WINDOW_SECONDS) {
  const seen = new Date(lastSeenAt).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(seen) || !Number.isFinite(current)) return false;
  return current - seen >= 0 && current - seen <= windowSeconds * 1000;
}

// 同一會員多分頁／多裝置只算一人：以 member_id（無會員列的管理員用 presence_key）
// 去重，保留最後活動時間最新的一列，並只留線上時間窗內的列。
export function dedupeOnlinePresence(rows, now = Date.now(), windowSeconds = PRESENCE_ONLINE_WINDOW_SECONDS) {
  const byMember = new Map();
  for (const row of rows || []) {
    if (!row || !isPresenceOnline(row.last_seen_at ?? row.lastSeenAt, now, windowSeconds)) continue;
    const key = row.member_id != null ? `member:${row.member_id}` : `key:${row.presence_key || row.presenceKey || ''}`;
    if (key === 'key:') continue;
    const seen = new Date(row.last_seen_at ?? row.lastSeenAt).getTime();
    const existing = byMember.get(key);
    if (!existing || seen > new Date(existing.last_seen_at ?? existing.lastSeenAt).getTime()) byMember.set(key, row);
  }
  return [...byMember.values()].sort((a, b) =>
    new Date(b.last_seen_at ?? b.lastSeenAt) - new Date(a.last_seen_at ?? a.lastSeenAt));
}

// 只有系統管理員（principal.role === 'admin'，含 env 管理員與 admin_scope='system'）
// 可以看線上名單；仲介管理者、一般會員都不行。
export function canViewOnlinePresence(principal) {
  return principal?.role === 'admin';
}

// ── 每日上線時數彙總（估計值）────────────────────────────────────────────
// 只保存「每天總秒數」，不保存逐次上線時間軸或頁面歷史。日期一律以
// Asia/Taipei（UTC+8、無日光節約）切分。Heartbeat 間隔封頂 90 秒：
// 關頁／斷線很久後回來的第一下 heartbeat 最多只補 90 秒，不灌水；
// 第一次 heartbeat（沒有上次紀錄）不計。同一會員多分頁共用一列
// presence，間隔以最後一次 heartbeat 為準，不會重複累計。
export const PRESENCE_CREDIT_CAP_SECONDS = 90;
export const PRESENCE_STATS_RETENTION_DAYS = 400;

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// 某個時刻在台北的日期 key（YYYY-MM-DD）。
export function taipeiDayKey(at = Date.now()) {
  const ms = new Date(at).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

// 台北某日 00:00 的 UTC epoch ms。
export function taipeiDayStartMs(dayKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''));
  if (!match) return NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - TAIPEI_OFFSET_MS;
}

export function addDaysToDayKey(dayKey, days) {
  const start = taipeiDayStartMs(dayKey);
  if (!Number.isFinite(start)) return null;
  return taipeiDayKey(start + days * DAY_MS);
}

// 把 [previousSeenAt, now] 的 heartbeat 間隔換算成每日 credit：
// 總量封頂 90 秒、從上次 heartbeat 起算，跨台北午夜正確拆到兩天。
// 回傳 [{ day, seconds }]，seconds 為整數；無上次紀錄或間隔異常回 []。
export function creditPresenceInterval(previousSeenAt, now = Date.now(),
  capSeconds = PRESENCE_CREDIT_CAP_SECONDS) {
  if (previousSeenAt == null || previousSeenAt === '') return [];
  const previous = new Date(previousSeenAt).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return [];
  const deltaSeconds = Math.floor((current - previous) / 1000);
  if (deltaSeconds <= 0) return [];
  let remaining = Math.min(deltaSeconds, capSeconds);
  let cursor = previous;
  const credits = [];
  while (remaining > 0) {
    const day = taipeiDayKey(cursor);
    const nextMidnight = taipeiDayStartMs(day) + DAY_MS;
    const untilMidnight = Math.floor((nextMidnight - cursor) / 1000);
    const seconds = Math.min(remaining, Math.max(untilMidnight, 0));
    if (seconds > 0) credits.push({ day, seconds });
    remaining -= seconds;
    cursor = nextMidnight;
    if (seconds === 0 && untilMidnight <= 0) break; // 防呆，避免無窮迴圈
  }
  return credits;
}

// 今日／本週（週一至週日）／本月／近 30 天的台北日期範圍。
export function presenceStatsRanges(now = Date.now()) {
  const today = taipeiDayKey(now);
  const todayStart = taipeiDayStartMs(today);
  // 台北日期的星期：把台北午夜換回 UTC 日期欄位讀 getUTCDay。
  const weekday = new Date(todayStart + TAIPEI_OFFSET_MS).getUTCDay(); // 0=日
  const sinceMonday = (weekday + 6) % 7;
  const weekStart = addDaysToDayKey(today, -sinceMonday);
  const weekEnd = addDaysToDayKey(weekStart, 6);
  const monthStart = `${today.slice(0, 8)}01`;
  const [year, month] = today.split('-').map(Number);
  const monthEnd = taipeiDayKey(Date.UTC(year, month, 0) - TAIPEI_OFFSET_MS);
  return {
    today,
    weekStart,
    weekEnd,
    monthStart,
    monthEnd,
    last30Start: addDaysToDayKey(today, -29),
  };
}

// 把每日彙總列（{day, online_seconds|seconds}）彙總成今日／週／月秒數。
export function summarizePresenceStats(rows, now = Date.now()) {
  const ranges = presenceStatsRanges(now);
  let todaySeconds = 0;
  let weekSeconds = 0;
  let monthSeconds = 0;
  for (const row of rows || []) {
    const day = String(row?.day || '').slice(0, 10);
    const seconds = Number(row?.online_seconds ?? row?.seconds ?? 0);
    if (!day || !Number.isFinite(seconds) || seconds <= 0) continue;
    if (day === ranges.today) todaySeconds += seconds;
    if (day >= ranges.weekStart && day <= ranges.weekEnd) weekSeconds += seconds;
    if (day >= ranges.monthStart && day <= ranges.monthEnd) monthSeconds += seconds;
  }
  return { ...ranges, todaySeconds, weekSeconds, monthSeconds };
}

// 近 N 天每日明細，缺資料的日子補 0，由舊到新。
export function buildDailyPresenceSeries(rows, now = Date.now(), days = 30) {
  const today = taipeiDayKey(now);
  const byDay = new Map();
  for (const row of rows || []) {
    const day = String(row?.day || '').slice(0, 10);
    const seconds = Number(row?.online_seconds ?? row?.seconds ?? 0);
    if (day && Number.isFinite(seconds)) byDay.set(day, (byDay.get(day) || 0) + seconds);
  }
  return Array.from({ length: days }, (_, index) => {
    const day = addDaysToDayKey(today, index - (days - 1));
    return { day, seconds: byDay.get(day) || 0 };
  });
}

export function formatOnlineDuration(totalSeconds, lang = 'zh') {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (lang === 'zh') {
    if (hours > 0) return `${hours} 小時 ${minutes} 分鐘`;
    if (minutes > 0) return `${minutes} 分鐘`;
    return seconds > 0 ? '不到 1 分鐘' : '0 分鐘';
  }
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return seconds > 0 ? '<1m' : '0m';
}

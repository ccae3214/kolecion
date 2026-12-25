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

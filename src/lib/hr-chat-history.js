// 聊天歷史分頁＋伺服器搜尋（第四輪第 15 項）的純函式：參數驗證、LIKE 跳脫、訊息合併。
// 權限仍由 accessibleRoom 把關；這裡只決定「查哪一段」，不放寬任何存取。

export const CHAT_PAGE_SIZE = 200; // 與既有「最近 200 則」相同，舊行為不變
export const CHAT_SEARCH_LIMIT = 50;
export const CHAT_SEARCH_MAX_LENGTH = 100;

// 解析 ?beforeId=&limit=&q=：
// - q 有值 → 搜尋模式（在同一間房內找含關鍵字的訊息，最新在前）
// - beforeId 有值 → 往前翻一頁（id 小於 beforeId 的最新 limit 則）
// - 都沒有 → 最新一頁（既有行為）
export function parseChatHistoryParams(searchParams) {
  const get = key => (typeof searchParams?.get === 'function' ? searchParams.get(key) : searchParams?.[key]);
  const q = String(get('q') || '').trim().slice(0, CHAT_SEARCH_MAX_LENGTH);
  if (q) return { mode: 'search', q, limit: CHAT_SEARCH_LIMIT };
  const afterRaw = get('afterId');
  const afterId = afterRaw == null || afterRaw === '' ? null : Number(afterRaw);
  if (afterId !== null && (!Number.isSafeInteger(afterId) || afterId < 1)) return { error: '訊息編號不正確。' };
  if (afterId) return { mode: 'newer', afterId, limit: CHAT_PAGE_SIZE };
  const beforeRaw = get('beforeId');
  const beforeId = beforeRaw == null || beforeRaw === '' ? null : Number(beforeRaw);
  if (beforeId !== null && (!Number.isSafeInteger(beforeId) || beforeId < 1)) return { error: '訊息編號不正確。' };
  const limitRaw = Number(get('limit'));
  const limit = Number.isSafeInteger(limitRaw) && limitRaw > 0
    ? Math.min(limitRaw, CHAT_PAGE_SIZE) : CHAT_PAGE_SIZE;
  return { mode: beforeId ? 'older' : 'latest', beforeId, limit };
}

// LIKE/ILIKE 跳脫：使用者輸入的 % _ \ 當一般字元找，不當萬用字元。
export function escapeLike(term) {
  return String(term || '').replace(/[\\%_]/g, ch => `\\${ch}`);
}

// 輪詢（最新一頁）與已載入的舊訊息合併：以 id 去重、依 id 排序，翻過的歷史不會被輪詢洗掉。
export function mergeChatMessages(existing = [], incoming = []) {
  const byId = new Map();
  for (const message of [...(existing || []), ...(incoming || [])]) {
    if (message && message.id != null) byId.set(Number(message.id), message);
  }
  return [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

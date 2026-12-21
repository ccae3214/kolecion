// 聊天介面小工具（第三輪第 4 項）：房間未讀優先排序、Enter 送出判斷、
// 分房草稿存取。純函式，方便迴歸測試；不碰權限與訊息內容本身。

// 未讀房間排前面（未讀數多的先），同組依最後訊息時間新→舊；
// 沒有最後訊息的房間排同組最後。回傳新陣列，不改動輸入順序。
export function sortChatRooms(rooms = []) {
  const time = room => {
    const value = room?.lastMessageAt ? Date.parse(room.lastMessageAt) : NaN;
    return Number.isNaN(value) ? -Infinity : value;
  };
  return [...rooms].sort((a, b) => {
    const unreadA = Number(a?.unreadCount) > 0 ? 1 : 0;
    const unreadB = Number(b?.unreadCount) > 0 ? 1 : 0;
    if (unreadA !== unreadB) return unreadB - unreadA;
    if (unreadA && Number(a.unreadCount) !== Number(b.unreadCount)) {
      return Number(b.unreadCount) - Number(a.unreadCount);
    }
    return time(b) - time(a);
  });
}

// 桌面 Enter 送出、Shift+Enter 換行；輸入法組字中（注音／拼音選字）不送出；
// 手機虛擬鍵盤（coarse pointer）的 Enter 只換行，避免誤送，改按送出鈕。
export function shouldSendChatOnEnter(event, { coarsePointer = false } = {}) {
  if (!event || event.key !== 'Enter' || event.shiftKey) return false;
  if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return false;
  if (coarsePointer) return false;
  return true;
}

export function isCoarsePointer() {
  try {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  } catch { return false; }
}

// 分房草稿：{ [roomId]: text }。存 sessionStorage（重新整理保留、關分頁清除，
// 共用電腦不留草稿）；空草稿不佔位。storage 可注入供測試。
export const CHAT_DRAFTS_KEY = 'hr-chat-drafts-v1';

function defaultStorage() {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}

export function readChatDrafts(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(CHAT_DRAFTS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, text]) => typeof text === 'string' && text),
    );
  } catch { return {}; }
}

export function writeChatDrafts(drafts, storage = defaultStorage()) {
  try {
    const clean = Object.fromEntries(
      Object.entries(drafts || {}).filter(([, text]) => typeof text === 'string' && text),
    );
    if (Object.keys(clean).length) storage?.setItem(CHAT_DRAFTS_KEY, JSON.stringify(clean));
    else storage?.removeItem(CHAT_DRAFTS_KEY);
    return clean;
  } catch { return drafts || {}; }
}

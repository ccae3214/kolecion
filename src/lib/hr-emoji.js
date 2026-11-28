// 聊天室的 emoji 面板：資料與純函式（不依賴 React，node:test 可以直接測試）。
// 都是單一碼位（或加 U+FE0F 的樣式）的 emoji，不含需要多個碼位組合的複合 emoji，舊手機與 Windows 也能正確顯示。

export const EMOJI_GROUPS = [
  { key: 'faces', icon: '😀', emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😍', '🥰', '😘', '😋', '😎', '🤩', '🥳', '😏', '😌', '😴', '🤔', '😬', '🙄', '😐', '😮', '😱', '😢', '😭', '😤', '😡', '🥺', '😷', '🤒', '🤗'] },
  { key: 'hands', icon: '👍', emojis: ['👍', '👎', '👌', '✌️', '🤞', '🤟', '🤙', '👋', '🙌', '👏', '🙏', '💪', '👀', '☝️', '👆', '👇', '👉', '👈', '✋', '🤝', '✍️'] },
  { key: 'symbols', icon: '❤️', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '💔', '💕', '💖', '💯', '✅', '❌', '⭕', '❓', '❗', '⚠️', '🔔', '🔥', '✨', '🎉', '🎊', '⭐', '🆗', '🆕'] },
  { key: 'work', icon: '📞', emojis: ['📞', '📱', '💻', '📄', '📎', '📅', '⏰', '📝', '📌', '🔒', '🔑', '📷', '🎥', '🎤', '🔊', '📍', '🏠', '🏥', '✈️', '🚗', '💼', '💰', '📦', '🛂', '🧳'] },
  { key: 'nature', icon: '🍚', emojis: ['🍚', '🍜', '🍕', '🍔', '☕', '🍵', '🍺', '🍎', '🍌', '🍉', '🎂', '🍰', '🐶', '🐱', '🌞', '🌙', '⛅', '🌧️', '🌈', '🌸', '⚽', '🏀', '🎵', '🎮'] },
];

export const ALL_EMOJIS = new Set(EMOJI_GROUPS.flatMap(group => group.emojis));
export const MAX_RECENT_EMOJIS = 16;
export const RECENT_EMOJI_STORAGE_KEY = 'hr-chat-recent-emoji';

// 在輸入框游標位置插入 emoji（有選取文字就取代選取的部分）。超過字數上限時回傳 null（不插入）。
// 回傳 { value, caret }：新的內容，以及插入後游標該在的位置。
export function insertAtCursor(value, start, end, emoji, max = 3000) {
  const text = typeof value === 'string' ? value : '';
  const clamp = number => Math.min(Math.max(Number.isInteger(number) ? number : text.length, 0), text.length);
  let from = clamp(start);
  let to = clamp(end);
  if (to < from) [from, to] = [to, from];
  const next = text.slice(0, from) + emoji + text.slice(to);
  if (next.length > max) return null;
  return { value: next, caret: from + emoji.length };
}

// 最近使用：新用的放最前面、不重複、最多 16 個。
export function addRecent(list, emoji, max = MAX_RECENT_EMOJIS) {
  if (!ALL_EMOJIS.has(emoji)) return Array.isArray(list) ? list.slice(0, max) : [];
  return [emoji, ...(Array.isArray(list) ? list : []).filter(item => item !== emoji)].slice(0, max);
}

// 從瀏覽器儲存的文字還原最近使用；格式不對或有不認識的字元就忽略（不信任儲存的內容）。
export function parseRecent(raw, max = MAX_RECENT_EMOJIS) {
  try {
    const list = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter(item => typeof item === 'string' && ALL_EMOJIS.has(item)))].slice(0, max);
  } catch { return []; }
}

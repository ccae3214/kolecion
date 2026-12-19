import { query } from '@/lib/db';
import { postNoticeToChat } from './hr-chat-notices.js';

// 把一則通知寫進會員的「系統通知」聊天室（資料庫版；純邏輯在 hr-chat-notices.js）。
export function postNotice(memberId, text) {
  return postNoticeToChat((sql, params) => query(sql, params), memberId, text);
}

// 聊天室系統訊息推播（第四輪第 7 項）：挑選／指派／撤回等系統訊息寫入機構聊天室後，
// 同步推播給該機構成員（排除操作者本人），仲介沒開系統也知道。
// 盡力而為：推播失敗只記 log，不影響原本操作。
import { query } from './db.js';
import { notifyChat } from './hr-call-notify-store.js';

/**
 * rooms：[{ roomId, agencyId }]（系統訊息已寫入的機構聊天室）
 * deps（測試注入）：{ run, notify }
 */
export async function pushAgencySystemMessages(rooms = [], { senderMemberId = null, senderName = '系統通知', body = '' } = {}, deps = {}) {
  const run = deps.run || query;
  const notify = deps.notify || notifyChat;
  let pushed = 0;
  for (const room of rooms || []) {
    if (!room?.roomId || !room?.agencyId || !body) continue;
    try {
      const members = await run('SELECT id FROM hr_members WHERE active=TRUE AND agency_id=$1', [room.agencyId]);
      const keys = (members || []).map(row => `member:${row.id}`)
        .filter(key => !senderMemberId || key !== `member:${senderMemberId}`);
      if (!keys.length) continue;
      await notify({ roomId: Number(room.roomId), title: '機構群組', from: senderName, body: String(body).slice(0, 300), keys });
      pushed += keys.length;
    } catch (error) {
      console.error('hr_chat_system_push_failed', error?.code || error?.name || 'Error');
    }
  }
  return pushed;
}

export function queueAgencySystemPush(rooms, options = {}) {
  pushAgencySystemMessages(rooms, options)
    .catch(error => console.error('hr_chat_system_push_failed', error?.code || error?.name || 'Error'));
}

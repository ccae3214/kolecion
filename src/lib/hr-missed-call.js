// 未接來電寫系統訊息（第四輪第 15 項）：通話響鈴到結束都沒人接（逾時／全員拒接／
// 撥打者先掛斷）時，在該聊天室留一則系統訊息，並走既有聊天推播通知被叫者，
// 事後打開聊天室就知道有人找過。盡力而為：寫入失敗只記 log，不影響通話本身。
import { query } from './db.js';
import { notifyChat } from './hr-call-notify-store.js';

export function missedCallBody({ from = '', video = false, reason = 'no-answer' } = {}) {
  const who = String(from || '對方').slice(0, 80);
  const kind = video ? '視訊' : '語音';
  if (reason === 'declined') return `📞 未接來電：${who} 撥打了${kind}通話，對方已拒接。`;
  return `📞 未接來電：${who} 撥打了${kind}通話，無人接聽。`;
}

// call：CallHub 結束未接通話時給的 { roomId, callId, from, startedBy, video, reason, keys }
// keys 是被叫者識別碼（推播對象）；startedBy 是撥打者識別碼（member:<編號> 或 admin:<email>）。
export async function recordMissedCall(call = {}, deps = {}) {
  const run = deps.run || query;
  const notify = deps.notify || notifyChat;
  const roomId = Number(call.roomId);
  if (!Number.isSafeInteger(roomId) || roomId < 1) return null;
  const body = missedCallBody(call);
  const memberMatch = /^member:(\d+)$/.exec(String(call.startedBy || ''));
  const inserted = await run(
    `INSERT INTO hr_chat_messages(room_id,member_id,sender_key,sender_name,sender_role,body)
     VALUES($1,$2,$3,$4,'system',$5) RETURNING id`,
    [roomId, memberMatch ? Number(memberMatch[1]) : null, call.startedBy || null,
      String(call.from || '系統通知').slice(0, 80), body]);
  const keys = (Array.isArray(call.keys) ? call.keys : []).filter(key => key && key !== call.startedBy);
  if (keys.length) {
    try {
      await notify({ roomId, title: call.title || '未接來電', from: call.from || '系統通知', body, keys });
    } catch (error) {
      console.error('hr_missed_call_push_failed', error?.code || error?.name || 'Error');
    }
  }
  return inserted?.[0]?.id ?? null;
}

// 伺服器啟動時登記（instrumentation-node.js）：信令伺服器結束未接通話時呼叫它，不等結果。
export function registerMissedCallHook() {
  if (globalThis.__hrCallMissedHook) return;
  globalThis.__hrCallMissedHook = call => {
    recordMissedCall(call).catch(error => console.error('hr_missed_call_failed', error?.code || error?.name || 'Error'));
  };
}

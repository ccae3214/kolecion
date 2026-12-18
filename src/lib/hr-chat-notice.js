// 系統管理者發的面試通知，同時以「私訊」出現在工作者的聊天室（管理者 ↔ 工作者）。
// 不 import '@/…'，node:test 可以直接測試；run 是 (sql, params) → 資料列陣列（與 src/lib/db 的 query 相同）。
import { inboxText } from './hr-inbox.js';

const LANGS = ['zh', 'en', 'tl'];

// 訊息內文：先用收件人的語言，非中文時再附上中文（管理者在同一個聊天室看到的是中文）。
export function interviewChatBody(payload, lang = 'zh') {
  const language = LANGS.includes(lang) ? lang : 'zh';
  const main = inboxText('interview', payload, language);
  if (!main) return null;
  const parts = [`${main.title}\n${main.body}`];
  if (language !== 'zh') {
    const zh = inboxText('interview', payload, 'zh');
    if (zh) parts.push('———', `${zh.title}\n${zh.body}`);
  }
  return parts.join('\n\n').slice(0, 3000);
}

// 語言與 LINE 通知一致：看 LINE 個人設定，沒有就工作者用英文。
async function languageOf(run, member) {
  if (member?.line_user_id) {
    try {
      const rows = await run('SELECT preferred_language FROM hr_line_member_settings WHERE line_user_id=$1', [member.line_user_id]);
      if (LANGS.includes(rows?.[0]?.preferred_language)) return rows[0].preferred_language;
    } catch { /* 還沒有語言設定表就用預設語言 */ }
  }
  return member?.role === 'worker' ? 'en' : 'zh';
}

/**
 * 在「發送者 ↔ 每位工作者帳號」的私訊聊天室寫入面試通知訊息。
 * sender：{ key（與 getReaderKey 相同）, memberId（沒有會員編號的環境變數管理員為 null）, name, role }。
 * 盡力而為：某位收件人失敗只記 log，不影響其他人與面試通知本身。
 * @returns {Promise<Map<number, number>>} 會員編號 → 聊天室編號（給推播點擊直接開到該聊天室）
 */
export async function postInterviewChatNotices(run, { sender, members, payload }) {
  const rooms = new Map();
  for (const member of members || []) {
    const memberId = Number(member?.id);
    const peerKey = `member:${memberId}`;
    if (!Number.isSafeInteger(memberId) || memberId < 1 || peerKey === sender.key) continue;
    try {
      const body = interviewChatBody(payload, await languageOf(run, member));
      if (!body) continue;
      const directKey = [sender.key, peerKey].sort().join('|');
      const room = (await run(`INSERT INTO hr_chat_rooms(room_type,direct_key) VALUES('direct',$1)
        ON CONFLICT(direct_key) WHERE room_type='direct' DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING id`, [directKey]))[0];
      const peerName = (await run('SELECT display_name FROM hr_members WHERE id=$1', [memberId]))[0]?.display_name || '';
      await run(`INSERT INTO hr_chat_participants(room_id,participant_key,member_id,display_name) VALUES($1,$2,$3,$4),($1,$5,$6,$7)
        ON CONFLICT(room_id,participant_key) DO NOTHING`, [room.id, sender.key, sender.memberId || null, sender.name, peerKey, memberId, peerName]);
      const message = (await run(`INSERT INTO hr_chat_messages(room_id,member_id,sender_name,sender_role,body,sender_key)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [room.id, sender.memberId || null, sender.name, sender.role, body, sender.key]))[0];
      await run(`INSERT INTO hr_chat_reads(reader_key,room_id,last_read_message_id) VALUES($1,$2,$3)
        ON CONFLICT(reader_key,room_id) DO UPDATE SET last_read_message_id=GREATEST(hr_chat_reads.last_read_message_id,EXCLUDED.last_read_message_id),updated_at=NOW()`, [sender.key, room.id, message.id]);
      rooms.set(memberId, Number(room.id));
    } catch (error) {
      console.error('hr_interview_chat_failed', error?.code || error?.name || 'Error');
    }
  }
  return rooms;
}

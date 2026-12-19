// 「系統通知」聊天室：每位會員一間、唯讀。LINE／Email／網頁推播／站內鈴鐺會發出去的通知，也會寫一則進這間聊天室，
// 會員在聊天室裡就看得到（錯過推播也不會漏掉）。
// 實作上它是一間只有本人的 direct 聊天室（direct_key = notice:member:<會員編號>），所以沿用聊天室既有的
// 參與者、未讀數、已讀標記；伺服器端用 isNoticeRoom 判斷後禁止發言、不讓系統管理員看到別人的通知聊天室。
// 不 import '@/…'，node:test 可以直接測試；資料庫讀寫由呼叫端傳入 run(sql, params) → rows。

export const NOTICE_KEY_PREFIX = 'notice:member:';
export const NOTICE_SENDER = '系統通知';
export const NOTICE_MAX_LENGTH = 2900;

export const noticeDirectKey = memberId => `${NOTICE_KEY_PREFIX}${memberId}`;
export const isNoticeKey = key => String(key || '').startsWith('notice:');
export const isNoticeRoom = room => room?.room_type === 'direct' && isNoticeKey(room.direct_key);

const validId = value => Number.isInteger(Number(value)) && Number(value) > 0;

// 寫一則系統通知到會員的通知聊天室（沒有房間就先建立）。回傳 { roomId, messageId }；參數不正確回傳 null。
export async function postNoticeToChat(run, memberId, text) {
  const body = String(text ?? '').trim().slice(0, NOTICE_MAX_LENGTH);
  if (!validId(memberId) || !body) return null;
  const id = Number(memberId);
  const room = (await run(`INSERT INTO hr_chat_rooms(room_type,direct_key) VALUES('direct',$1)
    ON CONFLICT(direct_key) WHERE room_type='direct' DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING id`, [noticeDirectKey(id)]))?.[0];
  if (!room) return null;
  // 同一則通知（內容完全相同）10 分鐘內只寫一次，避免重複送出時刷屏
  const duplicate = await run(`SELECT 1 FROM hr_chat_messages WHERE room_id=$1 AND sender_role='system' AND body=$2 AND created_at > NOW() - INTERVAL '10 minutes' LIMIT 1`, [room.id, body]);
  if (duplicate?.length) return null;
  await run(`INSERT INTO hr_chat_participants(room_id,participant_key,member_id,display_name)
    SELECT $1,$2,m.id,COALESCE(NULLIF(m.display_name,''),'') FROM hr_members m WHERE m.id=$3
    ON CONFLICT DO NOTHING`, [room.id, `member:${id}`, id]);
  const message = (await run(`INSERT INTO hr_chat_messages(room_id,member_id,sender_name,sender_role,body)
    VALUES($1,NULL,$2,'system',$3) RETURNING id`, [room.id, NOTICE_SENDER, body]))?.[0];
  return message ? { roomId: Number(room.id), messageId: Number(message.id) } : null;
}

// 聊天訊息冪等送出：前端每則訊息產生 clientMsgId（UUID），
// DB 以 (room_id, sender_key, client_msg_id) partial unique 擋重複
// （migration 0004）。重送同一 clientMsgId 回既有訊息、不重複通知。
// 沒帶 clientMsgId 的舊請求照常新增（client_msg_id 為 NULL，不受 unique 管）。

const CLIENT_MSG_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function validClientMsgId(value) {
  return typeof value === 'string' && CLIENT_MSG_ID_PATTERN.test(value) ? value : null;
}

// run(sql, params) 回傳 rows 陣列（lib/db 的 query 或 client.query 包裝皆可）。
// 回傳 { message, replayed }。
export async function insertChatMessage(run, { roomId, memberId, senderKey, senderName, senderRole, body, clientMsgId }) {
  const inserted = await run(
    `INSERT INTO hr_chat_messages(room_id,member_id,sender_key,sender_name,sender_role,body,client_msg_id)
     VALUES($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT(room_id,sender_key,client_msg_id) WHERE client_msg_id IS NOT NULL DO NOTHING
     RETURNING id,room_id,member_id,sender_name,sender_role,body,created_at`,
    [roomId, memberId || null, senderKey, senderName, senderRole, body, clientMsgId || null],
  );
  if (inserted[0]) return { message: inserted[0], replayed: false };
  const existing = await run(
    `SELECT id,room_id,member_id,sender_name,sender_role,body,created_at
     FROM hr_chat_messages WHERE room_id=$1 AND sender_key=$2 AND client_msg_id=$3`,
    [roomId, senderKey, clientMsgId],
  );
  return { message: existing[0], replayed: true };
}

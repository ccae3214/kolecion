import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';


import { getHrPrincipal } from '@/lib/hr-access';
import { accessibleRoom, getReaderKey } from '@/lib/hr-chat-room-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { notifyChat } from '@/lib/hr-call-notify-store';
import { insertChatMessage, validClientMsgId } from '@/lib/hr-chat-send';
import { MAX_UPLOAD_SIZE, cleanFilename, decryptFile, detectContentType, documentKey, encryptFile } from '@/lib/hr-file-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 聊天附件（第四輪第 15 項）：複用文件加密儲存（同一把 HR_DOCUMENT_ENCRYPTION_KEY、
// magic bytes 驗證、10 MB 上限）。上傳與下載權限同房間存取（accessibleRoom）：
// 只有能進這間房的人能傳、能下載；非成員一律 404，不洩漏附件是否存在。

async function principalOrError() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  const principal = await getHrPrincipal(session);
  if (!principal?.role) return { error: NextResponse.json({ error: 'HR membership required' }, { status: 403 }) };
  return { session, principal };
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  const key = documentKey();
  if (!key) return NextResponse.json({ error: '文件加密尚未設定，請在伺服器設定 HR_DOCUMENT_ENCRYPTION_KEY（32 bytes Base64）後重啟。' }, { status: 503 });
  try {
    const { session, principal, error } = await principalOrError();
    if (error) return error;
    let form;
    try { form = await request.formData(); }
    catch { return NextResponse.json({ error: '上傳資料格式不正確。' }, { status: 400 }); }
    const roomId = Number(form.get('roomId'));
    const file = form.get('file');
    const caption = typeof form.get('message') === 'string' ? form.get('message').trim().slice(0, 3000) : '';
    if (!Number.isSafeInteger(roomId) || roomId < 1 || !file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ error: '請選擇聊天室與要傳送的檔案。' }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_SIZE) {
      return NextResponse.json({ error: '附件大小需介於 1 byte 到 10 MB。', en: 'Attachments must be between 1 byte and 10 MB.' }, { status: 400 });
    }
    const room = await accessibleRoom(query, roomId, principal, session);
    if (!room) return NextResponse.json({ error: '你沒有權限在此聊天室發言。' }, { status: 404 });
    const plain = Buffer.from(await file.arrayBuffer());
    const contentType = detectContentType(plain);
    if (!contentType) return NextResponse.json({ error: '目前只接受 PDF、JPG 與 PNG 附件。', en: 'Only PDF, JPG and PNG attachments are accepted.' }, { status: 415 });
    const filename = cleanFilename(file.name, '附件');
    const { iv, authTag, encrypted, sha256 } = encryptFile(plain, key);
    const body = caption || `📎 ${filename}`;
    const client = await pool.connect();
    let message;
    try {
      await client.query('BEGIN');
      const sent = await insertChatMessage(
        async (sql, params) => (await client.query(sql, params)).rows,
        { roomId, memberId: principal.id, senderKey: getReaderKey(principal, session),
          senderName: principal.name || session.user.name || '管理者', senderRole: principal.role,
          body, clientMsgId: validClientMsgId(form.get('clientMsgId')) });
      message = sent.message;
      if (sent.replayed) {
        // 同一 clientMsgId 重送：附件已存過，回既有訊息，不重複存檔/通知。
        const existing = await client.query(
          'SELECT id,original_filename,content_type,size_bytes FROM hr_chat_attachments WHERE message_id=$1', [message.id]);
        if (existing.rows[0]) message.attachment = { id: Number(existing.rows[0].id), filename: existing.rows[0].original_filename, contentType: existing.rows[0].content_type, sizeBytes: existing.rows[0].size_bytes };
        await client.query('COMMIT');
        return NextResponse.json(message, { status: 200 });
      }
      const attachment = await client.query(
        `INSERT INTO hr_chat_attachments(message_id,room_id,original_filename,content_type,size_bytes,sha256,iv,auth_tag,encrypted_data)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [message.id, roomId, filename, contentType, plain.length, sha256, iv, authTag, encrypted]);
      message.attachment = { id: Number(attachment.rows[0].id), filename, contentType, sizeBytes: plain.length };
      await client.query(
        `INSERT INTO hr_chat_reads(reader_key,room_id,last_read_message_id) VALUES($1,$2,$3)
         ON CONFLICT(reader_key,room_id) DO UPDATE SET last_read_message_id=GREATEST(hr_chat_reads.last_read_message_id,EXCLUDED.last_read_message_id),updated_at=NOW()`,
        [getReaderKey(principal, session), roomId, message.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
    // 新訊息推播（與一般訊息相同口徑）：失敗只記 log，不影響送出。
    (async () => {
      const senderKey = getReaderKey(principal, session);
      let keys = [];
      if (room.room_type === 'direct') {
        const rows = await query('SELECT participant_key FROM hr_chat_participants WHERE room_id=$1', [room.id]);
        keys = rows.map(row => row.participant_key);
      } else {
        // 群組成員名單口徑與聊天 API 相同；這裡只取推播需要的 member key。
        const { caseRoomMemberSql, TRAINING_CENTER_MEMBER_SQL } = await import('@/lib/hr-chat-room-access');
        const rows = room.room_type === 'agency'
          ? await query('SELECT m.id FROM hr_members m WHERE m.active=TRUE AND m.agency_id=$1', [room.agency_id])
          : room.room_type === 'training_center'
            ? await query(`SELECT DISTINCT m.id FROM hr_members m WHERE m.active=TRUE AND (${TRAINING_CENTER_MEMBER_SQL})`, [room.center_id])
            : await query(`SELECT DISTINCT m.id FROM hr_members m LEFT JOIN hr_cases c ON c.id=$1 LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id WHERE m.active=TRUE AND ${caseRoomMemberSql()}`, [room.case_id]);
        keys = rows.map(row => `member:${row.id}`);
      }
      keys = keys.filter(item => item !== senderKey);
      if (keys.length) await notifyChat({ roomId, title: message.sender_name, from: message.sender_name, body, keys });
    })().catch(err => console.error('hr_chat_attachment_notify_failed', err?.code || err?.name || 'Error'));
    return NextResponse.json({ ...message, isMine: true }, { status: 201 });
  } catch (err) {
    console.error('hr_chat_attachment_upload_failed', err?.code || err?.name || 'Error');
    return NextResponse.json({ error: '附件未能送出，請稍後再試。' }, { status: 500 });
  }
}

export async function GET(request) {
  const key = documentKey();
  if (!key) return NextResponse.json({ error: '文件加密尚未設定。' }, { status: 503 });
  try {
    const { session, principal, error } = await principalOrError();
    if (error) return error;
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: '附件編號不正確。' }, { status: 400 });
    const rows = await query(
      'SELECT id,room_id,original_filename,content_type,size_bytes,iv,auth_tag,encrypted_data FROM hr_chat_attachments WHERE id=$1', [id]);
    const attachment = rows[0];
    // 權限同房間存取：不是房間成員就當附件不存在。
    if (!attachment || !(await accessibleRoom(query, Number(attachment.room_id), principal, session))) {
      return NextResponse.json({ error: '找不到此附件。' }, { status: 404 });
    }
    const plain = decryptFile(
      { iv: attachment.iv, authTag: attachment.auth_tag, encrypted: attachment.encrypted_data }, key);
    const filename = cleanFilename(attachment.original_filename, '附件');
    return new NextResponse(plain, {
      headers: {
        'Content-Type': attachment.content_type,
        'Content-Length': String(plain.length),
        'Content-Disposition': `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('hr_chat_attachment_download_failed', err?.code || err?.name || 'Error');
    return NextResponse.json({ error: '附件下載失敗，請稍後再試。' }, { status: 500 });
  }
}

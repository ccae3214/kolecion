import { getReaderKey, isOwnChatMessage, accessibleRoom, caseRoomAgencySql, caseRoomMemberSql, TRAINING_CENTER_MEMBER_SQL } from '@/lib/hr-chat-room-access';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { ensureSchema, ensureChatSchema } from '@/lib/hr-schema';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { getHrPrincipal, getAdminEmails, getAdminLineUserIds } from '@/lib/hr-access';
import { findChattableMember, listFriends, memberChatKey, rememberAdminIdentity, searchMembers } from '@/lib/hr-chat-friends';
import { trainingCenterIdOf } from '@/lib/hr-training-center-scope';
import { query } from '@/lib/db';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { notifyChat } from '@/lib/hr-call-notify-store';
import { caseContextActions, presentCaseContext } from '@/lib/hr-chat-case-context';
import { parseChatHistoryParams, escapeLike } from '@/lib/hr-chat-history';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function syncRooms() {
  // 新建的仲介機構與案件要有聊天室；這是資料同步（不是資料表遷移），所以留在請求路徑。
  await query("INSERT INTO hr_chat_rooms(room_type,agency_id) SELECT 'agency',id FROM hr_agencies WHERE active=TRUE ON CONFLICT DO NOTHING");
  await query("INSERT INTO hr_chat_rooms(room_type,case_id) SELECT 'case',id FROM hr_cases ON CONFLICT DO NOTHING");
  await query("INSERT INTO hr_chat_rooms(room_type,center_id) SELECT 'training_center',id FROM hr_members WHERE role='training_center' AND training_center_id IS NULL AND active=TRUE ON CONFLICT DO NOTHING");
}

// 好友列表：單獨聊天過的人自動加入；系統管理員彼此也找得到（見 src/lib/hr-chat-friends.js）。
function friendsOf(principal,session) {
  return listFriends(query,{principal,selfKey:getReaderKey(principal,session),adminEmails:getAdminEmails(),adminLineIds:getAdminLineUserIds()});
}
async function trackAdmin(principal,session) {
  // 用環境變數登記的管理員沒有會員資料列：記下名字，其他管理員才找得到他。
  if(principal.role==='admin'&&!principal.id)await rememberAdminIdentity(query,getReaderKey(principal,session),principal.name||session.user.name);
}

// 新訊息的通知對象：群組是聊天室成員（與「群組會員」清單、來電響鈴對象相同），私訊是對方；不含傳訊息的人。
async function recipientKeys(room,senderKey) {
  if(room.room_type==='direct'){
    const rows=await query('SELECT participant_key FROM hr_chat_participants WHERE room_id=$1',[room.id]);
    return rows.map(row=>row.participant_key).filter(key=>key!==senderKey);
  }
  const rows=room.room_type==='agency'
    ? await query('SELECT m.id FROM hr_members m WHERE m.active=TRUE AND m.agency_id=$1',[room.agency_id])
    : room.room_type==='training_center'
    ? await query(`SELECT DISTINCT m.id FROM hr_members m WHERE m.active=TRUE AND (${TRAINING_CENTER_MEMBER_SQL})`,[room.center_id])
    : await query(`SELECT DISTINCT m.id FROM hr_members m LEFT JOIN hr_cases c ON c.id=$1 LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id WHERE m.active=TRUE AND ${caseRoomMemberSql()}`,[room.case_id]);
  return rows.map(row=>`member:${row.id}`).filter(key=>key!==senderKey);
}
// 通知失敗不影響訊息送出：只記 log。
function notifyNewMessage(room,principal,session,message) {
  const senderKey=getReaderKey(principal,session);
  (async()=>{
    const keys=await recipientKeys(room,senderKey);
    if(!keys.length)return;
    const from=message.sender_name;
    const title=room.room_type==='direct'?from:presentRoom(room).title;
    await notifyChat({roomId:Number(room.id),title,from,body:message.body,keys});
  })().catch(error=>console.error('hr_chat_notify_failed',error?.code||error?.name||'Error'));
}

function presentRoom(room,lastMessage) {
  if(room.room_type==='direct')return {id:Number(room.id),roomType:'direct',title:room.peer_name||'私訊',subtitle:'會員私訊',lastMessage:lastMessage?.body||'',lastMessageAt:lastMessage?.created_at||null,unreadCount:Number(room.unread_count||0)};
  if(room.room_type==='training_center')return {id:Number(room.id),roomType:'training_center',title:`${room.center_name||''} · 訓練中心群組`,centerName:room.center_name||'',subtitle:'訓練中心聊天室',lastMessage:lastMessage?.body||'',lastMessageAt:lastMessage?.created_at||null,unreadCount:Number(room.unread_count||0)};
  return {
    id:Number(room.id), roomType:room.room_type,
    title:room.room_type==='agency'?`${room.agency_name} · 機構群組`:`${room.case_number} · ${room.worker_name}／${room.employer_name}`,
    agencyName:room.agency_name||'',caseNumber:room.case_number||'',workerName:room.worker_name||'',employerName:room.employer_name||'',
    subtitle:room.room_type==='agency'?'機構內部聊天室':`案件 · ${room.worker_name} · ${room.employer_name}`,
    lastMessage:lastMessage?.body||'', lastMessageAt:lastMessage?.created_at||null, unreadCount:Number(room.unread_count||0),
  };
}

export async function GET(request) {
  const session=await auth();
  if(!session?.user)return NextResponse.json({error:'Authentication required'},{status:401});
  try {
    await ensureSchema();
    const principal=await getHrPrincipal(session);
    if(!principal?.role)return NextResponse.json({error:'HR membership required'},{status:403});
    await ensureChatSchema();
    await ensureTrainingCenterSchema();
    await syncRooms();
    await trackAdmin(principal,session);
    const searchParams=new URL(request.url).searchParams;
    if(searchParams.get('friends')==='1')return NextResponse.json({friends:await friendsOf(principal,session),canSearchMembers:principal.role==='admin'});
    if(searchParams.has('memberSearch')){
      // 系統管理員可以搜尋所有啟用中的會員（好友列表只有聊過天的人與其他管理員）。
      if(principal.role!=='admin')return NextResponse.json({error:'只有系統管理員可以搜尋所有會員。',en:'Only system administrators can search all members.'},{status:403});
      const members=await searchMembers(query,{term:searchParams.get('memberSearch'),selfKey:getReaderKey(principal,session),adminEmails:getAdminEmails(),adminLineIds:getAdminLineUserIds()});
      return NextResponse.json({members});
    }
    const roomId=new URL(request.url).searchParams.get('roomId');
    if(roomId){
      if(!/^\d+$/.test(roomId))return NextResponse.json({error:'聊天室編號不正確。'},{status:400});
      const room=await accessibleRoom(query, Number(roomId),principal,session);
      if(!room)return NextResponse.json({error:'你沒有權限查看此聊天室。'},{status:404});
      // 案件上下文（第二輪第 15 項）：案件房標題點開時才另外查，不進 8 秒訊息輪詢。
      // 權限沿用 accessibleRoom——能進這間案件房的人（管理員、案件的工作者／雇主、菲律賓與台灣仲介全體）
      // 本來就看得到該案件與文件狀態；非案件房一律 404，不洩漏案件是否存在。
      if(searchParams.get('caseContext')==='1'){
        if(room.room_type!=='case'||!room.case_id)return NextResponse.json({error:'此聊天室沒有連結的案件。',en:'This chat is not linked to a case.'},{status:404});
        const [caseRow]=await query(`SELECT c.id,c.case_number,c.status,c.stage,c.job_type,c.expected_start_date,c.worker_id,
          w.name AS worker_name,e.name AS employer_name
          FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`,[room.case_id]);
        if(!caseRow)return NextResponse.json({error:'此聊天室沒有連結的案件。',en:'This chat is not linked to a case.'},{status:404});
        const [steps,documents]=await Promise.all([
          query('SELECT step_key,label,started_on,completed_on FROM hr_application_steps WHERE case_id=$1 ORDER BY id',[room.case_id]),
          query(`SELECT name,status,required,applicable,review_reason FROM hr_worker_documents WHERE worker_id=$1
            ORDER BY CASE status WHEN 'returned' THEN 0 WHEN 'missing' THEN 1 WHEN 'submitted' THEN 2 ELSE 3 END,updated_at DESC,id`,[caseRow.worker_id]),
        ]);
        // 跳轉入口依角色由後端決定（第三輪第 14 項）；能進房才拿得到，權限不放寬。
        return NextResponse.json({caseContext:{...presentCaseContext({caseRow,steps,documents}),actions:caseContextActions(principal)}});
      }
      // 歷史分頁＋伺服器搜尋（第四輪第 15 項）：預設最新 200 則（既有行為）；
      // beforeId 往前翻舊訊息、q 在本房內搜尋。權限都先過 accessibleRoom，非成員查不到。
      const history=parseChatHistoryParams(searchParams);
      if(history.error)return NextResponse.json({error:history.error},{status:400});
      const messageColumns=`m.id,m.room_id,m.member_id,m.sender_key,m.sender_name,m.sender_role,m.body,m.created_at,
        CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object('id',a.id,'filename',a.original_filename,'contentType',a.content_type,'sizeBytes',a.size_bytes) END AS attachment`;
      const messageFrom=`FROM hr_chat_messages m LEFT JOIN hr_chat_attachments a ON a.message_id=m.id`;
      let messages,hasMore=false;
      if(history.mode==='search'){
        messages=await query(`SELECT ${messageColumns} ${messageFrom}
          WHERE m.room_id=$1 AND m.body ILIKE $2 ESCAPE '\\' ORDER BY m.created_at DESC,m.id DESC LIMIT $3`,
          [room.id,`%${escapeLike(history.q)}%`,history.limit]);
        // 搜尋結果最新在前，畫面顯示時再依時間排；這裡回傳順序保持最新優先方便標示。
      }else if(history.mode==='newer'){
        // 增量輪詢：只抓 afterId 之後的新訊息，不重載整個對話。
        messages=await query(`SELECT ${messageColumns} ${messageFrom}
          WHERE m.room_id=$1 AND m.id>$2 ORDER BY m.id ASC LIMIT $3`,
          [room.id,history.afterId,history.limit]);
      }else{
        const rows=await query(`SELECT ${messageColumns} ${messageFrom}
          WHERE m.room_id=$1 AND ($2::bigint IS NULL OR m.id<$2) ORDER BY m.created_at DESC,m.id DESC LIMIT $3`,
          [room.id,history.beforeId,history.limit+1]);
        hasMore=rows.length>history.limit;
        messages=rows.slice(0,history.limit).reverse();
      }
      const members=room.room_type==='agency'
        ? await query(`SELECT m.id,m.display_name,m.role,a.name agency_name FROM hr_members m LEFT JOIN hr_agencies a ON a.id=m.agency_id WHERE m.active=TRUE AND m.agency_id=$1 ORDER BY m.display_name`,[room.agency_id])
        : room.room_type==='training_center'
        ? await query(`SELECT DISTINCT m.id,m.display_name,m.role,a.name agency_name FROM hr_members m LEFT JOIN hr_agencies a ON a.id=m.agency_id WHERE m.active=TRUE AND (${TRAINING_CENTER_MEMBER_SQL}) ORDER BY m.display_name`,[room.center_id])
        : room.room_type==='case'
        ? await query(`SELECT DISTINCT m.id,m.display_name,m.role,a.name agency_name FROM hr_members m LEFT JOIN hr_agencies a ON a.id=m.agency_id LEFT JOIN hr_cases c ON c.id=$1 LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id WHERE m.active=TRUE AND ${caseRoomMemberSql()} ORDER BY m.display_name`,[room.case_id])
        : await query(`SELECT id,display_name,role,NULL::text AS agency_name FROM hr_members WHERE id IN (SELECT member_id FROM hr_chat_participants WHERE room_id=$1 AND member_id IS NOT NULL) ORDER BY display_name`,[room.id]);
      const peer=room.room_type==='direct'?(await query(`SELECT display_name FROM hr_chat_participants WHERE room_id=$1 AND participant_key<>$2 LIMIT 1`,[room.id,getReaderKey(principal,session)]))[0]?.display_name:null;
      // sender_key 含管理員的 email／LINE ID，只用來判斷 isMine，不回傳給前端。
      const messagesWithMine=messages.map(message=>{const {sender_key,...rest}=message;return {...rest,isMine:isOwnChatMessage(message,principal,session)};});
      return NextResponse.json({room:presentRoom({...room,peer_name:peer},history.mode==='search'?null:messages[messages.length-1]),messages:messagesWithMine,hasMore,oldestId:messages.length?Number(messages[0].id):null,search:history.mode==='search'?history.q:null,members:members.map(member=>({id:Number(member.id),name:member.display_name,role:member.role,agencyName:member.agency_name||'',isMe:principal.id!=null&&Number(member.id)===Number(principal.id)}))});
    }
    const readerKey=getReaderKey(principal,session);
    const rooms=await query(`SELECT r.id,r.room_type,r.agency_id,r.case_id,r.center_id,a.name agency_name,c.case_number,w.name worker_name,e.name employer_name,cm.display_name center_name,
      (SELECT p.display_name FROM hr_chat_participants p WHERE p.room_id=r.id AND p.participant_key<>$6 LIMIT 1) peer_name,
      (SELECT json_build_object('body',m.body,'created_at',m.created_at) FROM hr_chat_messages m WHERE m.room_id=r.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS last_message
      ,(SELECT COUNT(*)::int FROM hr_chat_messages unread
        LEFT JOIN hr_chat_reads reads ON reads.room_id=r.id AND reads.reader_key=$6
        WHERE unread.room_id=r.id AND unread.id>COALESCE(reads.last_read_message_id,0)
          AND unread.sender_key IS DISTINCT FROM $6
          AND ($7::bigint IS NULL OR unread.member_id IS DISTINCT FROM $7::bigint)) AS unread_count
      FROM hr_chat_rooms r LEFT JOIN hr_agencies a ON a.id=r.agency_id LEFT JOIN hr_cases c ON c.id=r.case_id
      LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id LEFT JOIN hr_members cm ON cm.id=r.center_id
      WHERE (r.room_type='direct' AND EXISTS(SELECT 1 FROM hr_chat_participants p WHERE p.room_id=r.id AND p.participant_key=$6))
        OR $1::text='admin'
        OR ($1::text='agency' AND r.room_type='agency' AND r.agency_id=$2)
        OR ($1::text='worker' AND r.room_type='case' AND c.worker_id=$3)
        OR ($1::text='employer' AND r.room_type='case' AND c.employer_id=$4)
        OR ($1::text='training_center' AND r.room_type='training_center' AND r.center_id=$5)
        OR ($1::text='worker' AND r.room_type='training_center' AND EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
          WHERE cl.center_id=r.center_id AND en.worker_id=$3))
        OR ($1::text='agency' AND r.room_type='training_center' AND EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_workers tw ON tw.id=en.worker_id
          WHERE cl.center_id=r.center_id AND tw.agency_id=$2))
        OR ($1::text='agency' AND r.room_type='case' AND ${caseRoomAgencySql('$2')}) ORDER BY r.created_at DESC`,
    [principal.role,principal.agency_id||null,principal.worker_id||null,principal.employer_id||null,principal.role==='training_center'?trainingCenterIdOf(principal):principal.id||null,readerKey,principal.id||null]);
    return NextResponse.json({rooms:rooms.map(room=>presentRoom(room,room.last_message))});
  } catch(error) {
    console.error('hr_chat_read_failed',error?.code||error?.name||'Error');
    return NextResponse.json({error:'無法讀取聊天室，請稍後再試。'},{status:503});
  }
}

export async function POST(request) {
  const session=await auth();
  if(!session?.user)return NextResponse.json({error:'Authentication required'},{status:401});
  if(!requestIsSameOrigin(request))return NextResponse.json({error:'請從本站提交資料。'},{status:403});
  try {
    await ensureSchema();
    const principal=await getHrPrincipal(session);
    if(!principal?.role)return NextResponse.json({error:'HR membership required'},{status:403});
    await ensureChatSchema();
    await ensureTrainingCenterSchema();
    await syncRooms();
    await trackAdmin(principal,session);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({error:'訊息格式不正確。',en:'Invalid message.'},{status:400});
    const roomId=Number(body.roomId),message=typeof body.message==='string'?body.message.trim():'';
    if(body.type==='friend'){
      // 從好友列表直接開私訊：只能對自己的好友（單獨聊天過的人），系統管理員還可以對其他系統管理員。
      const selfKeyForFriend=getReaderKey(principal,session);
      let friend=(await friendsOf(principal,session)).find(item=>item.key===body.targetKey);
      // 系統管理員可以私訊任何啟用中的會員（從搜尋結果開啟，識別碼是 member:<會員編號>）。
      const searchedId=principal.role==='admin'&&!friend&&typeof body.targetKey==='string'?/^member:(\d+)$/.exec(body.targetKey)?.[1]:null;
      if(searchedId)friend=await findChattableMember(query,{memberId:searchedId,selfKey:selfKeyForFriend,adminEmails:getAdminEmails(),adminLineIds:getAdminLineUserIds()});
      if(!friend)return NextResponse.json({error:'只能私訊好友或其他系統管理員。',en:'You can only message friends or other system administrators.'},{status:403});
      const selfKey=selfKeyForFriend,directKey=[selfKey,friend.key].sort().join('|');
      const created=await query(`INSERT INTO hr_chat_rooms(room_type,direct_key) VALUES('direct',$1) ON CONFLICT(direct_key) WHERE room_type='direct' DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING id`,[directKey]);
      await query(`INSERT INTO hr_chat_participants(room_id,participant_key,member_id,display_name) VALUES($1,$2,$3,$4),($1,$5,$6,$7) ON CONFLICT(room_id,participant_key) DO NOTHING`,[created[0].id,selfKey,principal.id||null,principal.name||session.user.name||'管理者',friend.key,friend.memberId,friend.name]);
      return NextResponse.json({roomId:Number(created[0].id)});
    }
    if(body.type==='direct'){
      const targetId=Number(body.targetMemberId);
      if(!Number.isSafeInteger(roomId)||roomId<1||!Number.isSafeInteger(targetId)||targetId<1)return NextResponse.json({error:'會員或聊天室資料不正確。'},{status:400});
      const source=await accessibleRoom(query, roomId,principal,session);
      if(!source||source.room_type==='direct')return NextResponse.json({error:'無法從此聊天室建立私訊。'},{status:404});
      const eligible=source.room_type==='agency'
        ? await query(`SELECT id,display_name FROM hr_members WHERE active=TRUE AND agency_id=$1 AND id=$2`,[source.agency_id,targetId])
        : source.room_type==='training_center'
        ? await query(`SELECT m.id,m.display_name FROM hr_members m WHERE m.active=TRUE AND m.id=$2 AND (${TRAINING_CENTER_MEMBER_SQL})`,[source.center_id,targetId])
        : await query(`SELECT m.id,m.display_name FROM hr_members m LEFT JOIN hr_cases c ON c.id=$1 LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id WHERE m.active=TRUE AND m.id=$2 AND ${caseRoomMemberSql()}`,[source.case_id,targetId]);
      if(!eligible[0]||Number(targetId)===Number(principal.id))return NextResponse.json({error:'只能私訊此群組內的其他會員。'},{status:403});
      // 對方若是用環境變數登記的管理員，他實際登入時的識別碼是 admin:<email>，私訊與來電要送到那個識別碼。
      const targetRow=(await query('SELECT id,email,line_user_id FROM hr_members WHERE id=$1',[targetId]))[0];
      const selfKey=getReaderKey(principal,session),otherKey=memberChatKey(targetRow,getAdminEmails(),getAdminLineUserIds()),directKey=[selfKey,otherKey].sort().join('|');
      const inserted=await query(`INSERT INTO hr_chat_rooms(room_type,direct_key) VALUES('direct',$1) ON CONFLICT(direct_key) WHERE room_type='direct' DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING id`,[directKey]);
      await query(`INSERT INTO hr_chat_participants(room_id,participant_key,member_id,display_name) VALUES($1,$2,$3,$4),($1,$5,$6,$7) ON CONFLICT(room_id,participant_key) DO NOTHING`,[inserted[0].id,selfKey,principal.id||null,principal.name||session.user.name||'管理者',otherKey,targetId,eligible[0].display_name]);
      return NextResponse.json({roomId:Number(inserted[0].id)});
    }
    if(body.type==='read'){
      if(!Number.isSafeInteger(roomId)||roomId<1)return NextResponse.json({error:'聊天室編號不正確。'},{status:400});
      const room=await accessibleRoom(query, roomId,principal,session);
      if(!room)return NextResponse.json({error:'你沒有權限查看此聊天室。'},{status:404});
      await query(`INSERT INTO hr_chat_reads(reader_key,room_id,last_read_message_id)
        SELECT $1,$2,COALESCE(MAX(id),0) FROM hr_chat_messages WHERE room_id=$2
        ON CONFLICT(reader_key,room_id) DO UPDATE SET last_read_message_id=GREATEST(hr_chat_reads.last_read_message_id,EXCLUDED.last_read_message_id),updated_at=NOW()`,[getReaderKey(principal,session),roomId]);
      return NextResponse.json({ok:true});
    }
    if(!Number.isSafeInteger(roomId)||roomId<1||!message||message.length>3000)return NextResponse.json({error:'訊息不可空白，且最多 3000 字。'},{status:400});
    const room=await accessibleRoom(query, roomId,principal,session);
    if(!room)return NextResponse.json({error:'你沒有權限在此聊天室發言。'},{status:404});
    const inserted=await query(`INSERT INTO hr_chat_messages(room_id,member_id,sender_key,sender_name,sender_role,body)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id,room_id,member_id,sender_name,sender_role,body,created_at`,
    [roomId,principal.id||null,getReaderKey(principal,session),principal.name||session.user.name||'管理者',principal.role,message]);
    await query(`INSERT INTO hr_chat_reads(reader_key,room_id,last_read_message_id) VALUES($1,$2,$3)
      ON CONFLICT(reader_key,room_id) DO UPDATE SET last_read_message_id=GREATEST(hr_chat_reads.last_read_message_id,EXCLUDED.last_read_message_id),updated_at=NOW()`,[getReaderKey(principal,session),roomId,inserted[0].id]);
    notifyNewMessage(room,principal,session,inserted[0]);
    return NextResponse.json(inserted[0],{status:201});
  } catch(error) {
    if(error instanceof SyntaxError)return NextResponse.json({error:'訊息格式不正確。'},{status:400});
    console.error('hr_chat_send_failed',error?.code||error?.name||'Error');
    return NextResponse.json({error:'訊息未能送出，請稍後再試。'},{status:500});
  }
}

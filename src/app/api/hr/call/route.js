import { getReaderKey, accessibleRoom, caseRoomMemberSql, TRAINING_CENTER_MEMBER_SQL } from '@/lib/hr-chat-room-access';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { ensureSchema, ensureChatSchema } from '@/lib/hr-schema';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { getHrPrincipal } from '@/lib/hr-access';
import { query } from '@/lib/db';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { buildIceServers, callSecret, signTicket } from '@/lib/hr-call-ticket';
import { createSfuToken, newSfuIdentity, sfuConfig } from '@/lib/hr-call-sfu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 響鈴對象：群組是聊天室成員（與聊天室「群組會員」清單相同），私訊是對方。
async function inviteeKeys(room) {
  if(room.room_type==='direct'){
    const rows=await query('SELECT participant_key FROM hr_chat_participants WHERE room_id=$1',[room.id]);
    return rows.map(row=>row.participant_key);
  }
  const rows=room.room_type==='agency'
    ? await query('SELECT m.id FROM hr_members m WHERE m.active=TRUE AND m.agency_id=$1',[room.agency_id])
    : room.room_type==='training_center'
    ? await query(`SELECT DISTINCT m.id FROM hr_members m WHERE m.active=TRUE AND (${TRAINING_CENTER_MEMBER_SQL})`,[room.center_id])
    : await query(`SELECT DISTINCT m.id FROM hr_members m LEFT JOIN hr_cases c ON c.id=$1 LEFT JOIN hr_workers w ON w.id=c.worker_id LEFT JOIN hr_employers e ON e.id=c.employer_id WHERE m.active=TRUE AND ${caseRoomMemberSql()}`,[room.case_id]);
  return rows.map(row=>`member:${row.id}`);
}

const NOT_CONFIGURED={error:'通話功能尚未設定（伺服器缺少 NEXTAUTH_SECRET）。',en:'Calling is not configured (the server is missing NEXTAUTH_SECRET).'};

export async function POST(request) {
  const session=await auth();
  if(!session?.user)return NextResponse.json({error:'Authentication required'},{status:401});
  if(!requestIsSameOrigin(request))return NextResponse.json({error:'請從本站提交資料。'},{status:403});
  const secret=callSecret();
  if(!secret)return NextResponse.json(NOT_CONFIGURED,{status:503});
  try {
    await ensureSchema();
    const principal=await getHrPrincipal(session);
    if(!principal?.role)return NextResponse.json({error:'HR membership required'},{status:403});
    await ensureChatSchema();
    await ensureTrainingCenterSchema();
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({error:'資料格式不正確。',en:'Invalid request.'},{status:400});
    const key=getReaderKey(principal,session);
    const name=principal.name||session.user.name||'管理者';
    // 連線票證：讓這個瀏覽器的 WebSocket 登記成「這個人在線」，才收得到來電。
    if(body.type==='presence')return NextResponse.json({ticket:signTicket({p:'presence',k:key,n:name},secret,60)});
    const roomId=Number(body.roomId);
    if(body.type!=='room'||!Number.isSafeInteger(roomId)||roomId<1)return NextResponse.json({error:'聊天室編號不正確。',en:'Invalid chat room.'},{status:400});
    const room=await accessibleRoom(query, roomId,principal,session);
    if(!room)return NextResponse.json({error:'你沒有權限在此聊天室通話。',en:'You do not have access to call in this chat.'},{status:404});
    const allInvitees=(await inviteeKeys(room)).filter(item=>item!==key);
    // 通話選對象（第四輪第 15 項）：群組通話可指定要響鈴的成員，不全員廣播。
    // 指定名單一律與房間成員交集（不能叫房外的人）；沒指定維持既有全員響鈴（舊版畫面相容）。
    let invitees=allInvitees;
    if(Array.isArray(body.targetMemberIds)&&body.targetMemberIds.length){
      const wanted=new Set(body.targetMemberIds.map(id=>`member:${Number(id)}`));
      invitees=allInvitees.filter(item=>wanted.has(item));
      if(!invitees.length)return NextResponse.json({error:'選擇的通話對象不在此聊天室。',en:'The selected call recipients are not in this chat.'},{status:400});
    }
    const groupTitle=room.room_type==='agency'?`${room.agency_name} · 機構群組`:room.room_type==='training_center'?`${room.center_name} · 訓練中心群組`:`${room.case_number} · ${room.worker_name}／${room.employer_name}`;
    let title=groupTitle,callTitle=groupTitle;
    if(room.room_type==='direct'){
      // 私訊：撥的人看到對方的名字，對方看到撥的人的名字
      const peer=await query('SELECT display_name FROM hr_chat_participants WHERE room_id=$1 AND participant_key<>$2 LIMIT 1',[room.id,key]);
      title=peer[0]?.display_name||'私訊';
      callTitle=name;
    }
    // 有設定自架 SFU（LiveKit）時：票證記下「這通電話走 SFU」與這個人的 LiveKit 識別碼，並附上連 SFU 的限時憑證；沒設定就維持彼此直連。
    const sfu=sfuConfig();
    const lk=sfu?newSfuIdentity():null;
    const ticket=signTicket({k:key,n:name,r:Number(room.id),invitees,ct:callTitle,...(sfu?{sfu:true,lk}:{})},secret,90);
    const sfuInfo=sfu?{url:sfu.url,token:await createSfuToken(sfu,{identity:lk,name,roomId:room.id})}:null;
    return NextResponse.json({ticket,roomId:Number(room.id),roomType:room.room_type,title,iceServers:buildIceServers(process.env,key),...(sfuInfo?{sfu:sfuInfo}:{})});
  } catch(error) {
    if(error instanceof SyntaxError)return NextResponse.json({error:'資料格式不正確。',en:'Invalid request.'},{status:400});
    console.error('hr_call_ticket_failed',error?.code||error?.name||'Error');
    return NextResponse.json({error:'無法開始通話，請稍後再試。',en:'Unable to start the call. Please try again later.'},{status:503});
  }
}

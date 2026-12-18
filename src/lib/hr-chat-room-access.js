import { trainingCenterIdOf } from './hr-training-center-scope.js';

// Chat, calls and push share the existing identity and room rules without changing authorization.
export function getReaderKey(principal,session) {
  if(principal.id)return `member:${principal.id}`;
  return `admin:${session.user.email?.trim().toLowerCase()||session.user.lineUserId||'unknown'}`;
}

// 判斷訊息是不是目前登入者發的（自己的氣泡靠右）。
// 用環境變數登記的管理員沒有會員編號，member_id 一律是 NULL，只比 member_id 永遠比不到，
// 所以新訊息另外存 sender_key（與 getReaderKey 相同的識別碼）來比對。
// 舊訊息沒有 sender_key：會員訊息用 member_id 比；環境變數管理員的舊訊息只能用
// 「管理員角色＋同名」推定是本人發的（舊資料沒有留下 email／LINE ID 可比）。
export function isOwnChatMessage(message,principal,session) {
  if(message.sender_key)return message.sender_key===getReaderKey(principal,session);
  if(message.member_id!=null&&principal.id!=null)return Number(message.member_id)===Number(principal.id);
  if(principal.role==='admin'&&!principal.id&&message.member_id==null&&message.sender_role==='admin'){
    const currentName=String(principal.name||session?.user?.name||'管理者').trim();
    return String(message.sender_name||'').trim()===currentName;
  }
  return false;
}

export async function accessibleRoom(query, roomId, principal, session) {
  const readerKey=getReaderKey(principal,session);
  const result=await query(`SELECT r.id,r.room_type,r.agency_id,r.case_id,r.center_id,
      a.name AS agency_name,c.case_number,w.name AS worker_name,e.name AS employer_name,cm.display_name AS center_name
    FROM hr_chat_rooms r LEFT JOIN hr_agencies a ON a.id=r.agency_id
    LEFT JOIN hr_cases c ON c.id=r.case_id LEFT JOIN hr_workers w ON w.id=c.worker_id
    LEFT JOIN hr_employers e ON e.id=c.employer_id LEFT JOIN hr_members cm ON cm.id=r.center_id
    WHERE r.id=$1 AND (
      $2::text='admin'
      OR ($2::text='agency' AND r.room_type='agency' AND r.agency_id=$3)
      OR ($2::text='worker' AND r.room_type='case' AND c.worker_id=$4)
      OR ($2::text='employer' AND r.room_type='case' AND c.employer_id=$5)
      OR ($2::text='training_center' AND r.room_type='training_center' AND r.center_id=$7)
      OR ($2::text='worker' AND r.room_type='training_center' AND EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
        WHERE cl.center_id=r.center_id AND en.worker_id=$4))
      OR ($2::text='agency' AND r.room_type='training_center' AND EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_workers tw ON tw.id=en.worker_id
        WHERE cl.center_id=r.center_id AND tw.agency_id=$3))
      OR (r.room_type='direct' AND EXISTS(SELECT 1 FROM hr_chat_participants p WHERE p.room_id=r.id AND p.participant_key=$8))
      OR ($2::text='agency' AND $6::text='taiwan' AND r.room_type='case' AND (
        EXISTS(SELECT 1 FROM hr_job_order_candidates jc JOIN hr_job_order_routes jr ON jr.id=jc.route_id JOIN hr_job_order_agencies ja ON ja.id=jr.order_agency_id
          WHERE jc.case_id=c.id AND ja.taiwan_agency_id=$3 AND (ja.broker_member_id IS NULL OR ja.broker_member_id=$7))
        OR (NOT EXISTS(SELECT 1 FROM hr_job_order_candidates jc WHERE jc.case_id=c.id) AND e.agency_id=$3)
      ))
    )`,[roomId,principal.role,principal.agency_id||null,principal.worker_id||null,principal.employer_id||null,principal.agency_type||null,principal.role==='training_center'?trainingCenterIdOf(principal):principal.id||null,readerKey]);
  return result[0]||null;
}

export const TRAINING_CENTER_MEMBER_SQL=`m.id=$1 OR m.training_center_id=$1
  OR m.worker_id IN (SELECT en.worker_id FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE cl.center_id=$1)
  OR m.agency_id IN (SELECT tw.agency_id FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_workers tw ON tw.id=en.worker_id WHERE cl.center_id=$1 AND tw.agency_id IS NOT NULL)`;

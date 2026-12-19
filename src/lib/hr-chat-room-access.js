import { trainingCenterIdOf } from './hr-training-center-scope.js';

// Chat, calls and push share the existing identity and room rules without changing authorization.
export function getReaderKey(principal,session) {
  if(principal.id)return `member:${principal.id}`;
  return `admin:${session.user.email?.trim().toLowerCase()||session.user.lineUserId||'unknown'}`;
}

export async function accessibleRoom(query, roomId, principal, session) {
  const readerKey=getReaderKey(principal,session);
  const result=await query(`SELECT r.id,r.room_type,r.agency_id,r.case_id,r.center_id,r.direct_key,
      a.name AS agency_name,c.case_number,w.name AS worker_name,e.name AS employer_name,cm.display_name AS center_name
    FROM hr_chat_rooms r LEFT JOIN hr_agencies a ON a.id=r.agency_id
    LEFT JOIN hr_cases c ON c.id=r.case_id LEFT JOIN hr_workers w ON w.id=c.worker_id
    LEFT JOIN hr_employers e ON e.id=c.employer_id LEFT JOIN hr_members cm ON cm.id=r.center_id
    WHERE r.id=$1 AND (
      ($2::text='admin' AND NOT (r.room_type='direct' AND r.direct_key LIKE 'notice:%')) -- 系統通知聊天室是個人的，管理員也只看得到自己的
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

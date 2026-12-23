import { trainingCenterIdOf } from './hr-training-center-scope.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';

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

// 案件房成員的單一口徑（第四輪第 1 項）：案件的工作者、雇主、工作者所屬菲律賓仲介全體、
// 案件負責台灣仲介全體（caseTaiwanAgencySql：需求單派送的仲介，沒有需求單才看雇主所屬仲介）。
// 進房（accessibleRoom／房間列表）、群組會員清單、新訊息推播、來電響鈴、私訊對象全部共用這套定義，
// 不再出現「收得到推播與響鈴、列在會員清單，卻進不了房」的矛盾；台灣仲介同事不分是否負責業務都能進。
// 別名固定：m=hr_members、c=hr_cases、w=hr_workers、e=hr_employers。
export function caseRoomMemberSql() {
  return `(m.worker_id=c.worker_id OR m.employer_id=c.employer_id OR m.agency_id=w.agency_id OR m.agency_id=${caseTaiwanAgencySql()})`;
}

// 房間列表查詢用的同一口徑（登入者是仲介時）：agencyPlaceholder 是 agency_id 的參數位置（如 '$2'）；
// 查詢裡要有 c／w／e 三個別名。與 caseRoomMemberSql 的仲介部分一致。
export function caseRoomAgencySql(agencyPlaceholder) {
  return `(${agencyPlaceholder}=w.agency_id OR ${agencyPlaceholder}=${caseTaiwanAgencySql()})`;
}

const sameId = (a, b) => a != null && b != null && Number(a) === Number(b);

// 純函式判定（accessibleRoom 查出房間與案件歸屬後用這裡決定）：
// room 需含 room_type、agency_id、center_id、worker_id、employer_id、worker_agency_id、
// case_taiwan_agency_id、worker_enrolled、agency_enrolled、is_participant。
export function canAccessRoom(principal, room) {
  if (!principal?.role || !room) return false;
  if (principal.role === 'admin') return true;
  if (room.room_type === 'direct') return Boolean(room.is_participant);
  if (room.room_type === 'agency') {
    return principal.role === 'agency' && sameId(principal.agency_id, room.agency_id);
  }
  if (room.room_type === 'case') {
    if (principal.role === 'worker') return sameId(principal.worker_id, room.worker_id);
    if (principal.role === 'employer') return sameId(principal.employer_id, room.employer_id);
    if (principal.role === 'agency') {
      return sameId(principal.agency_id, room.worker_agency_id) || sameId(principal.agency_id, room.case_taiwan_agency_id);
    }
    return false;
  }
  if (room.room_type === 'training_center') {
    if (principal.role === 'training_center') return sameId(trainingCenterIdOf(principal), room.center_id);
    if (principal.role === 'worker') return Boolean(room.worker_enrolled);
    if (principal.role === 'agency') return Boolean(room.agency_enrolled);
    return false;
  }
  return false;
}

export async function accessibleRoom(query, roomId, principal, session) {
  const readerKey=getReaderKey(principal,session);
  const result=await query(`SELECT r.id,r.room_type,r.agency_id,r.case_id,r.center_id,
      a.name AS agency_name,c.case_number,w.name AS worker_name,e.name AS employer_name,cm.display_name AS center_name,
      c.worker_id,c.employer_id,w.agency_id AS worker_agency_id,${caseTaiwanAgencySql()} AS case_taiwan_agency_id,
      EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
        WHERE cl.center_id=r.center_id AND en.worker_id=$3) AS worker_enrolled,
      EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_workers tw ON tw.id=en.worker_id
        WHERE cl.center_id=r.center_id AND tw.agency_id=$2) AS agency_enrolled,
      EXISTS(SELECT 1 FROM hr_chat_participants p WHERE p.room_id=r.id AND p.participant_key=$4) AS is_participant
    FROM hr_chat_rooms r LEFT JOIN hr_agencies a ON a.id=r.agency_id
    LEFT JOIN hr_cases c ON c.id=r.case_id LEFT JOIN hr_workers w ON w.id=c.worker_id
    LEFT JOIN hr_employers e ON e.id=c.employer_id LEFT JOIN hr_members cm ON cm.id=r.center_id
    WHERE r.id=$1`,[roomId,principal.agency_id||null,principal.worker_id||null,readerKey]);
  const room=result[0]||null;
  return room && canAccessRoom(principal, room) ? room : null;
}

export const TRAINING_CENTER_MEMBER_SQL=`m.id=$1 OR m.training_center_id=$1
  OR m.worker_id IN (SELECT en.worker_id FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE cl.center_id=$1)
  OR m.agency_id IN (SELECT tw.agency_id FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_workers tw ON tw.id=en.worker_id WHERE cl.center_id=$1 AND tw.agency_id IS NOT NULL)`;

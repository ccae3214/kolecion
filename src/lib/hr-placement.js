// 在台工作者管理（入境後）的純函式與常數，不碰資料庫；資料庫的部分在 hr-placement-store.js。
// 不 import '@/…'，node:test 可直接測試。
//
// 這個模組補的是入境後「提醒」之外的兩件事（入境後的期限提醒在 hr-post-arrival.js，不在這裡重做）：
//   1. 聘僱許可期限與期滿續聘：記錄許可到期日與續聘進度，依勞動部的續聘期間提醒。
//   2. 在台聘僱結束：轉換雇主、終止聘僱、失聯、期滿返國。前三種依《就業服務法》第 56 條，
//      雇主要在 3 日內以書面通知地方主管機關、移民署與警察機關（並副知勞動部），這裡記錄事由、期限與是否已通報。
// 這裡只做「記錄與提醒」，不代為通報，也不判斷是否符合通報要件；通報單據請在「法定留存紀錄」留存。
//
// 期限一律只加日曆日、不扣假日順延：法定期限末日遇週末或國定假日可以順延，
// 所以這裡算出的日期只會比實際早、不會晚（與 hr-post-arrival.js 同一個原則）。
import { addMonthsIso, daysUntil, parseIsoDate, taipeiToday } from './hr-expiry-reminders.js';
import { addDaysIso, buildPostArrivalReminders } from './hr-post-arrival.js';

export { taipeiToday };

// 在台狀態。active 以外都是「已結束」，結束時一定有結束日。
export const PLACEMENT_END_STATUSES = ['transferred', 'terminated', 'absconded', 'completed'];
export const PLACEMENT_STATUSES = ['active', ...PLACEMENT_END_STATUSES];
// 續聘進度：尚未處理／已送件／已核准／不續聘。
export const RENEWAL_STATUSES = ['pending', 'filed', 'approved', 'declined'];

// 就業服務法第 56 條：連續曠職 3 日失去聯繫，或聘僱關係終止 → 3 日內書面通知。期滿返國不在此列。
export const NOTICE_REQUIRED = { transferred: true, terminated: true, absconded: true, completed: false };
export const NOTICE_DAYS = 3;

// 勞動部期滿續聘：屆滿前 4 個月內取得招募許可函、屆滿前 2 至 4 個月內提出申請；
// 逾期最晚可在屆滿前補行申請，但同一移工只能補行 1 次。
export const RENEWAL_WINDOW_MONTHS = 4;
export const RENEWAL_RECOMMENDED_MONTHS = 2;

export const MIN_PERMIT_DATE = '2015-01-01';
export const MAX_PERMIT_YEARS_AHEAD = 5;
export const MAX_NOTE_LENGTH = 300;
export const MAX_REASON_LENGTH = 300;

// 伺服器回傳的錯誤：code 給畫面依語言顯示，中文訊息給沒有對照時使用。
export const PLACEMENT_ERRORS = {
  forbidden: '僅台灣仲介或系統管理者可以管理在台工作者。',
  bad_body: '請求內容不正確。',
  bad_case: '請選擇案件。',
  bad_action: '不支援的操作。',
  bad_date: '日期格式不正確，請使用 YYYY-MM-DD。',
  permit_date_range: '聘僱許可到期日不合理（需在 2015 年之後、未來 5 年內）。',
  bad_renewal: '請選擇續聘進度。',
  permit_required: '要標記續聘已送件、已核准或不續聘，請先填寫聘僱許可到期日。',
  bad_status: '請選擇結束原因。',
  end_in_future: '結束日不能晚於今天。',
  note_long: '備註太長（最多 300 字）。',
  notice_in_future: '通報日不能晚於今天。',
  notice_before_end: '通報日不能早於結束日。',
  notice_not_required: '這種結束原因不需要登記通報。',
  not_ended: '這位工作者目前是在職狀態，沒有可操作的結束紀錄。',
  reason_required: '請填寫原因。',
  reason_long: '原因太長（最多 300 字）。',
  case_not_found: '找不到此案件，或不屬於你的機構。',
  no_agency: '此案件沒有負責的台灣仲介，無法管理。',
  not_arrived: '這位工作者還沒有登記實際入境日期，請先在申辦進度填寫「實際入境」。',
  ended: '這位工作者的在台聘僱已結束；如需修改，請先改回在職。',
  already_ended: '已經登記過結束，請先改回在職再重新登記。',
  server: '操作失敗，請稍後再試。',
};

const text = value => String(value ?? '').trim();
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;

// 管理者與台灣仲介可以管理；回傳 { agencyId }（管理者沒指定時為 null＝不限機構），沒有權限回傳 null。
// 管理者在代特定台灣仲介操作時可以傳 requestedAgencyId，寫入與列表都會限制在該機構。
export function placementActor(principal, requestedAgencyId = null) {
  if (principal?.role === 'admin') return { agencyId: validId(requestedAgencyId) ? Number(requestedAgencyId) : null };
  if (principal?.role === 'agency' && principal.agency_type === 'taiwan' && validId(principal.agency_id)) return { agencyId: Number(principal.agency_id) };
  return null;
}

export function canAccessAgency(actor, agencyId) {
  if (!actor) return false;
  return actor.agencyId === null || Number(actor.agencyId) === Number(agencyId);
}

// 設定聘僱許可到期日與續聘進度。到期日留空＝清除。回傳 { error: code } 或 { value }。
export function normalizePermitInput(body, today = taipeiToday()) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.caseId)) return { error: 'bad_case' };
  const raw = text(body.permitEndOn);
  let permitEndOn = null;
  if (raw) {
    if (!parseIsoDate(raw)) return { error: 'bad_date' };
    const latest = addMonthsIso(today, MAX_PERMIT_YEARS_AHEAD * 12);
    if (raw < MIN_PERMIT_DATE || raw > latest) return { error: 'permit_date_range' };
    permitEndOn = raw;
  }
  const renewalStatus = text(body.renewalStatus) || 'pending';
  if (!RENEWAL_STATUSES.includes(renewalStatus)) return { error: 'bad_renewal' };
  if (renewalStatus !== 'pending' && !permitEndOn) return { error: 'permit_required' };
  return { value: { caseId: Number(body.caseId), permitEndOn, renewalStatus } };
}

// 登記在台聘僱結束。結束日不能晚於今天（事情發生後才登記）。
export function normalizeEndInput(body, today = taipeiToday()) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.caseId)) return { error: 'bad_case' };
  if (!PLACEMENT_END_STATUSES.includes(body.status)) return { error: 'bad_status' };
  const endedOn = text(body.endedOn);
  if (!parseIsoDate(endedOn) || endedOn < MIN_PERMIT_DATE) return { error: 'bad_date' };
  if (endedOn > today) return { error: 'end_in_future' };
  const note = text(body.note);
  if (note.length > MAX_NOTE_LENGTH) return { error: 'note_long' };
  return { value: { caseId: Number(body.caseId), status: body.status, endedOn, note } };
}

// 登記「已書面通報」。通報日預設今天，不能晚於今天。
export function normalizeNoticeInput(body, today = taipeiToday()) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.caseId)) return { error: 'bad_case' };
  const noticeSentOn = text(body.noticeSentOn) || today;
  if (!parseIsoDate(noticeSentOn)) return { error: 'bad_date' };
  if (noticeSentOn > today) return { error: 'notice_in_future' };
  return { value: { caseId: Number(body.caseId), noticeSentOn } };
}

// 改回在職（登記錯誤時用）：一定要有原因，原因會寫進操作紀錄。
export function normalizeReopenInput(body) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.caseId)) return { error: 'bad_case' };
  const reason = text(body.reason);
  if (!reason) return { error: 'reason_required' };
  if (reason.length > MAX_REASON_LENGTH) return { error: 'reason_long' };
  return { value: { caseId: Number(body.caseId), reason } };
}

// 期滿續聘階段。
//   no_permit：還沒填許可到期日；upcoming：還沒到申請期間；window：申請期間（屆滿前 4 至 2 個月）
//   late：已過建議時間、屆滿前最後補行；expired：許可已到期仍在職
//   filed／approved／declined：依續聘進度（到期前都不再催）
export function renewalPhase({ permitEndOn, renewalStatus = 'pending' } = {}, today = taipeiToday()) {
  if (!parseIsoDate(permitEndOn)) return { phase: 'no_permit', daysLeft: null, windowStart: null, recommendedBy: null };
  const windowStart = addMonthsIso(permitEndOn, -RENEWAL_WINDOW_MONTHS);
  const recommendedBy = addMonthsIso(permitEndOn, -RENEWAL_RECOMMENDED_MONTHS);
  const daysLeft = daysUntil(today, permitEndOn);
  const base = { daysLeft, windowStart, recommendedBy };
  if (renewalStatus === 'approved') return { phase: 'approved', ...base };
  if (renewalStatus === 'declined') return { phase: 'declined', ...base };
  if (renewalStatus === 'filed') return { phase: 'filed', ...base };
  if (daysLeft < 0) return { phase: 'expired', ...base };
  if (today < windowStart) return { phase: 'upcoming', ...base };
  if (today <= recommendedBy) return { phase: 'window', ...base };
  return { phase: 'late', ...base };
}

// 結束後的通報期限：結束日（失聯則為認定連續曠職失聯的那一天）加 3 日。
// state：sent 準時通報／sent_late 逾期才通報／pending 還在期限內／overdue 已逾期沒有通報。
export function endNotice({ status, endedOn, noticeSentOn } = {}, today = taipeiToday()) {
  if (!NOTICE_REQUIRED[status] || !parseIsoDate(endedOn)) return null;
  const dueOn = addDaysIso(endedOn, NOTICE_DAYS);
  if (noticeSentOn) return { state: noticeSentOn <= dueOn ? 'sent' : 'sent_late', dueOn, sentOn: noticeSentOn, daysLeft: null };
  const daysLeft = daysUntil(today, dueOn);
  return { state: daysLeft < 0 ? 'overdue' : 'pending', dueOn, sentOn: null, daysLeft };
}

// 注意程度：urgent 要立刻處理、soon 近期要處理、none 沒事。
export function placementAttention(view) {
  if (view.status !== 'active') {
    if (view.notice?.state === 'overdue') return 'urgent';
    return view.notice?.state === 'pending' ? 'soon' : 'none';
  }
  const phase = view.renewal?.phase;
  if (phase === 'late' || phase === 'expired' || (view.reminders || []).some(reminder => reminder.overdue)) return 'urgent';
  if (phase === 'window' || (view.reminders || []).length) return 'soon';
  return 'none';
}

const ATTENTION_ORDER = { urgent: 0, soon: 1, none: 2 };

// 資料庫的一列 → 畫面用的一筆。row 需要：案件／工作者／雇主欄位、step_dates（進度日期）、medical_status、placement 欄位。
export function buildPlacementView(row, today = taipeiToday()) {
  const status = PLACEMENT_STATUSES.includes(row.placement_status) ? row.placement_status : 'active';
  const steps = row.step_dates && typeof row.step_dates === 'object' ? row.step_dates : {};
  const view = {
    caseId: Number(row.case_id), caseNumber: row.case_number || '', caseStatus: row.case_status || '',
    workerId: Number(row.worker_id), workerName: row.worker_name || '', nationality: row.nationality || '',
    employerName: row.employer_name || '', agencyId: row.agency_id ? Number(row.agency_id) : null,
    status, entryOn: steps.actual_entry || null, workStartOn: steps.work_start || null, arcExpiryOn: steps.arc_expiry || null,
    permitEndOn: row.permit_end_on || null, renewalStatus: row.renewal_status || 'pending',
    endedOn: row.ended_on || null, endNote: row.end_note || '', noticeSentOn: row.notice_sent_on || null,
    updatedBy: row.updated_by || '', updatedAt: row.updated_at || null,
  };
  if (status === 'active') {
    view.renewal = renewalPhase({ permitEndOn: view.permitEndOn, renewalStatus: view.renewalStatus }, today);
    view.reminders = buildPostArrivalReminders({ steps, medicalStatus: row.medical_status || 'not_scheduled' }, today);
    view.notice = null;
  } else {
    view.renewal = null;
    view.reminders = [];
    view.notice = endNotice({ status, endedOn: view.endedOn, noticeSentOn: view.noticeSentOn }, today);
  }
  view.attention = placementAttention(view);
  return view;
}

// 排序：要處理的在前；同程度時，在職者依許可到期日由近到遠（沒填的放後面），已結束者依結束日由新到舊。
export function sortPlacements(views) {
  return [...views].sort((a, b) => {
    const level = ATTENTION_ORDER[a.attention] - ATTENTION_ORDER[b.attention];
    if (level) return level;
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (a.status !== 'active' && b.status === 'active') return 1;
    if (a.status !== 'active') return String(b.endedOn || '').localeCompare(String(a.endedOn || ''));
    return String(a.permitEndOn || '9999-99-99').localeCompare(String(b.permitEndOn || '9999-99-99')) || a.caseId - b.caseId;
  });
}

// 總覽數字。
export function summarizePlacements(views = []) {
  const summary = { active: 0, ended: 0, urgent: 0, renewalOpen: 0, noticeOpen: 0, noPermit: 0 };
  for (const view of views) {
    if (view.status === 'active') {
      summary.active += 1;
      if (view.renewal?.phase === 'window' || view.renewal?.phase === 'late') summary.renewalOpen += 1;
      if (view.renewal?.phase === 'no_permit') summary.noPermit += 1;
    } else {
      summary.ended += 1;
      if (view.notice?.state === 'pending' || view.notice?.state === 'overdue') summary.noticeOpen += 1;
    }
    if (view.attention === 'urgent') summary.urgent += 1;
  }
  return summary;
}

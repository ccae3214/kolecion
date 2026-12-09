// 誰可以推進一張需求單（挑選人選、安排面試、錄用／未錄用）：
// 雇主本人、系統管理者，以及雇主目前所屬、且承接這張需求單的台灣仲介（代雇主處理）。
const sameId = (a, b) => Number(a) > 0 && Number(a) === Number(b);

export const ORDER_ASSIST_FORBIDDEN = '只有雇主本人、系統管理者或雇主所屬台灣仲介可以處理這張需求單。';

export function isOrderActor(principal) {
  if (principal?.role === 'employer' || principal?.role === 'admin') return true;
  return principal?.role === 'agency' && principal.agency_type === 'taiwan';
}

// taiwanAgencyId：需求單指派的台灣仲介；尚未指派時省略，只比對雇主目前所屬仲介。
export function canActOnOrder(principal, { employerId, employerAgencyId, taiwanAgencyId = employerAgencyId } = {}) {
  if (!isOrderActor(principal)) return false;
  if (principal.role === 'admin') return true;
  if (principal.role === 'employer') return sameId(principal.employer_id, employerId);
  return sameId(principal.agency_id, employerAgencyId) && sameId(principal.agency_id, taiwanAgencyId);
}

// 聊天室通知的開頭（接在「雇主 …」前面）：代雇主操作時要講清楚是誰做的。
export function pickActorPrefix(role) {
  if (role === 'admin') return '系統管理者代';
  return role === 'agency' ? '台灣仲介代' : '';
}

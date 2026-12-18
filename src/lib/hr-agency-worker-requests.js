// 菲律賓仲介審核「選了自己仲介的新進工作者」。
// 申請人註冊時選的菲律賓仲介（requested_agency_id）就是審核人：該仲介的員工可以核准或退回，
// 系統管理者仍然可以在會員管理審核同一批申請（誰先處理就以誰為準）。
// 純函式與錯誤文字放這裡，資料庫寫入在 hr-agency-worker-requests-store.js。

export const WORKER_REQUEST_ACTIONS = new Set(['approve', 'reject']);

// 錯誤代碼 → 中文說明（畫面依語言顯示中文或英文，英文在 hr-translations-ph-review.js）。
export const WORKER_REQUEST_ERRORS = {
  forbidden: '只有菲律賓仲介的員工可以審核新進工作者。',
  action_invalid: '請選擇核准或退回。',
  id_invalid: '申請編號不正確。',
  not_found: '找不到這筆申請，可能已經由其他人處理完成。',
  agency_inactive: '你的仲介機構已停用，無法核准新進工作者。',
};

// 只有「啟用中、屬於菲律賓仲介」的仲介員工；系統管理者走會員管理或管理後台的菲律賓仲介工作區。
export function canReviewWorkerRequests(principal) {
  return !!principal && principal.role === 'agency' && principal.agency_type === 'philippines' && Number.isInteger(Number(principal.agency_id)) && Number(principal.agency_id) > 0;
}

// 系統管理者在管理後台代菲律賓仲介審核時，必須明確帶 agencyId；機構是否存在、是否啟用由伺服器查資料庫驗證。
export function canAdminReviewWorkerRequests(principal, requestedAgencyId) {
  return principal?.role === 'admin' && /^\d+$/.test(String(requestedAgencyId ?? '')) && Number(requestedAgencyId) > 0;
}

// 回傳 { error: 代碼 } 或 { id, action }。
export function normalizeWorkerRequestAction(body) {
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return { error: 'id_invalid' };
  const action = String(body?.action || '');
  if (!WORKER_REQUEST_ACTIONS.has(action)) return { error: 'action_invalid' };
  return { id, action };
}

// 申請人姓名可能是 LINE／Google 顯示名稱：審核畫面只顯示姓名、登入方式與信箱，不顯示 LINE 識別碼。
export function publicWorkerRequest(row) {
  return {
    id: Number(row.id),
    name: String(row.display_name || '').trim() || '—',
    email: String(row.email || ''),
    login: row.line_user_id ? 'line' : 'google',
    createdAt: row.created_at || null,
  };
}

// Existing rejected status is reused to avoid schema changes. The append-only marker
// distinguishes agency withdrawal from an employer rejection; it never grants access.
export const WITHDRAWAL_MARKER = '\n[agency-withdrawal] ';

export function isWithdrawnRecommendation(candidate) {
  return candidate?.status === 'rejected' && String(candidate.notes || '').includes(WITHDRAWAL_MARKER);
}

// 管理者刪除由錄用建立的案件時，同樣沿用 rejected 並加上標記：代表「錄用已取消」，不是雇主面試未錄用。
export const CASE_DELETED_MARKER = '\n[case-deleted] ';

export function isHireCancelledByCaseDeletion(candidate) {
  return candidate?.status === 'rejected' && String(candidate.notes || '').includes(CASE_DELETED_MARKER);
}

export function canWithdrawRecommendation(candidate) {
  return candidate?.agency_recommendation === true && candidate.status === 'proposed'
    && !candidate.interview_at && !candidate.case_id;
}

export function recommendationStatus(candidate) {
  if (candidate?.status === 'rejected' && String(candidate.notes || '').includes('\n[employer-withdrawal] ')) return '雇主已撤回';
  if (isWithdrawnRecommendation(candidate)) return '已撤回推薦';
  if (isHireCancelledByCaseDeletion(candidate)) return '錄用已取消（案件已刪除）';
  if (candidate?.status === 'passed' && candidate.deposit_paid_at) return '已結單';
  return ({ proposed: '待面試', scheduled: '已安排面試', passed: '已錄用', rejected: '未錄用' })[candidate?.status] || candidate?.status || '';
}

// 取消需求單／撤回人選的純函式（前端元件與後端共用，不可 import 伺服器模組）。
export const EMPLOYER_WITHDRAWAL_MARKER = '\n[employer-withdrawal] ';

export const isEmployerWithdrawn = candidate => candidate?.status === 'rejected' && String(candidate.notes || '').includes(EMPLOYER_WITHDRAWAL_MARKER);

// 需求單是否還能取消：進行中、而且還沒有錄用（錄用會建立案件）的人選。
export function canCancelOrder(order, candidates = []) {
  if (order?.status !== 'open') return false;
  return !candidates.some(row => Number(row.job_order_id) === Number(order.id) && (row.status === 'passed' || row.case_id));
}

// 人選是否還能撤回：待面試或已安排面試、還沒有案件、不是已經撤回。
export function canWithdrawCandidate(candidate) {
  return ['proposed', 'scheduled'].includes(candidate?.status) && !candidate.case_id;
}

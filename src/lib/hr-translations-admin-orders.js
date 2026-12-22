// 系統管理頁「媒合需求單」新增／編輯／刪除的英文對照。由 hr-translations.jsx 的 translateHrText 串接使用。
export const ADMIN_ORDER_EN = {
  '搜尋需求單編號、雇主、工作類型、仲介或人選': 'Search order no., employer, job type, agency or candidate',
  '找不到符合的需求單': 'No matching job orders',
  '請調整關鍵字或清除搜尋。': 'Adjust the keyword or clear the search.',
  '已取消與已錄用的需求單預設不列；請調整關鍵字、清除搜尋，或切換需求狀態。': 'Cancelled and hired orders are hidden by default. Adjust the keyword, clear the search, or change the order status filter.',
  '此需求單已額滿或已取消，無法取消。': 'This job order is filled or already cancelled, so it cannot be cancelled.',
  '這張需求單已有錄用的工作者與申辦案件，無法直接取消。請聯絡系統管理者先撤銷錄用。': 'This job order already has a hired worker and a case, so it cannot be cancelled directly. Ask a system administrator to revert the hire first.',
  '此需求單已額滿或已取消，無法撤回人選。': 'This job order is filled or cancelled, so candidates cannot be withdrawn.',
  '只能撤回還沒錄用的人選（待面試或已安排面試）。': 'Only candidates who are not hired yet (awaiting or scheduled for interview) can be withdrawn.',
  '此人選已被撤回，無法安排面試或錄用。': 'This candidate was withdrawn, so an interview or hire is not possible.',
  '人選資料不正確。': 'The candidate data is not valid.',
  '找不到此需求單。': 'Job order not found.',
  '雇主已撤回': 'Withdrawn by employer',
  '取消需求': 'Cancel job order', '撤回人選': 'Withdraw candidate',
  '確認取消需求單？取消後仲介不會再處理這張需求單，已建立的紀錄會保留。': 'Cancel this job order? Agencies will stop working on it. Existing records are kept.',
  '確認撤回這位人選？撤回後不會再安排面試或錄用，工作者資料與紀錄都會保留。': 'Withdraw this candidate? No interview or hire will be arranged. The worker’s profile and records are kept.',
  '需求單已取消。': 'Job order cancelled.', '已撤回人選。': 'Candidate withdrawn.', '保留需求': 'Keep it', '確認取消': 'Cancel the order', '確認撤回': 'Withdraw',
  '只有雇主本人、系統管理者或雇主所屬台灣仲介可以處理這張需求單。': 'Only the employer, a system administrator or the employer’s Taiwan agency can handle this job order.',
  '無法讀取可挑選的工作者。': 'Could not load the available workers.',
  '找不到此工作需求的人選。': 'Candidate not found for this job order.',
  '面試結果不正確。': 'The interview result is not valid.',
  '面試時間格式不正確。': 'The interview time format is not valid.',
  '此需求單已額滿或取消，無法更新面試或錄用。': 'This job order is filled or cancelled, so the interview or hire cannot be updated.',
  '台灣仲介與此人選的菲律賓仲介目前沒有有效的相互認證，無法安排面試或錄用。': 'The Taiwan agency and this candidate’s Philippine agency have no valid mutual certification, so an interview or hire is not possible.',
  '此指定已撤回，無法安排面試或錄用。': 'This designation was withdrawn.',
  '此工作者已有進行中的正式申辦案件，不能重複錄用。': 'This worker already has an active case and cannot be hired again.',
  '此需求單的錄用人數已達需求人數。': 'This job order has already reached its headcount.',
  '此需求單已額滿或取消，無法再挑選工作者。': 'This job order is filled or cancelled. No more workers can be picked.',
  '此需求單已進入面試或錄用階段，無法再挑選工作者。': 'This job order is already at the interview or hiring stage. No more workers can be picked.',
  '雇主尚未指派有效的台灣仲介，請聯絡管理者確認。': 'The employer has no valid Taiwan agency. Please contact the administrator.',
  '此工作者不符合工作類型、已停用或已建立案件。': 'This worker does not match the job type, is inactive or already has a case.',
  '這位工作者已加入此需求單。': 'This worker is already on this job order.',
  '新增需求單': 'New job order',
  '建立需求單': 'Create job order',
  '儲存修改': 'Save changes',
  '儲存中…': 'Saving…',
  '雇主': 'Employer',
  '需求狀態': 'Order status',
  '操作': 'Actions',
  '需求單已更新': 'Job order updated',
  '需求單已建立': 'Job order created',
  '請選擇雇主。': 'Please choose an employer.',
  '工作類型、需求人數或日期格式不正確。': 'The job type, headcount or date format is not valid.',
  '需求單資料不正確。': 'The job order data is not valid.',
  '找不到雇主資料。': 'Employer record not found.',
  '雇主資料目前已停用，請先啟用後再建立需求單。': 'This employer is inactive. Activate it before creating a job order.',
  '雇主資料尚未指派所屬台灣仲介，請先設定。': 'This employer has no Taiwan agency assigned. Please set one first.',
  '指定業務必須是雇主所屬仲介的有效會員。': 'The assigned broker must be an active member of the employer’s agency.',
  '此需求單已有錄用工作者建立案件，無法刪除；請改將狀態設為「已取消」。': 'This job order already has a case created for a hired worker and cannot be deleted. Set its status to “Cancelled” instead.',
  '仲介指派與指定人選紀錄會一併刪除，此操作無法復原。': 'The agency assignments and designated candidate records will be deleted too. This cannot be undone.',
};

// 含動態內容的訊息（需求單編號與標題）。
export function translateAdminOrderPattern(text) {
  let match = text.match(/^編輯需求單 #(\d+)$/);
  if (match) return `Edit job order #${match[1]}`;
  match = text.match(/^已刪除需求單 #(\d+)$/);
  if (match) return `Deleted job order #${match[1]}`;
  match = text.match(/^確定刪除需求單 #(\d+)（(.*)）？仲介指派與指定人選紀錄會一併刪除，此操作無法復原。$/s);
  if (match) return `Delete job order #${match[1]} (${match[2]})? The agency assignments and designated candidate records will be deleted too. This cannot be undone.`;
  return '';
}

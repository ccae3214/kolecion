// 系統管理頁「媒合需求單」新增／編輯／刪除的英文對照。由 hr-translations.jsx 的 translateHrText 串接使用。
export const ADMIN_ORDER_EN = {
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
  '仲介指派與推薦人選紀錄會一併刪除，此操作無法復原。': 'The agency assignments and recommended candidate records will be deleted too. This cannot be undone.',
};

// 含動態內容的訊息（需求單編號與標題）。
export function translateAdminOrderPattern(text) {
  let match = text.match(/^編輯需求單 #(\d+)$/);
  if (match) return `Edit job order #${match[1]}`;
  match = text.match(/^已刪除需求單 #(\d+)$/);
  if (match) return `Deleted job order #${match[1]}`;
  match = text.match(/^確定刪除需求單 #(\d+)（(.*)）？仲介指派與推薦人選紀錄會一併刪除，此操作無法復原。$/s);
  if (match) return `Delete job order #${match[1]} (${match[2]})? The agency assignments and recommended candidate records will be deleted too. This cannot be undone.`;
  return '';
}

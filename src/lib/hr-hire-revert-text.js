// 「撤銷錄用，退回媒合」的畫面文字（中文／英文）。伺服器錯誤用 code 對應；沒有專屬翻譯的語言由 copyFor 退回英文。
import { HIRE_REVERT_ERRORS } from './hr-hire-revert.js';

export const HIRE_REVERT_TEXT = {
  zh: {
    button: '撤銷錄用，退回媒合',
    confirmLabel: '撤銷錄用',
    confirm: (caseNumber, worker) => `確定撤銷案件「${caseNumber}」的錄用，讓「${worker}」退回媒合階段？\n\n這件案件的待辦、體檢訓練與申請程序紀錄會一併刪除（工作者的文件與雇主資料會保留）。工作者會回到這張需求單的「指定中」名單，需求單會重新開放，之後可以重新安排面試或錄用，也可以繼續挑選其他人。此操作無法復原。`,
    success: (caseNumber, worker, orderId) => `已撤銷案件「${caseNumber}」的錄用，「${worker}」已退回需求單 #${orderId} 的媒合階段。`,
    failed: '撤銷失敗',
    errors: { ...HIRE_REVERT_ERRORS, origin: '請從本站提交資料。' },
  },
  en: {
    button: 'Undo hire, return to matching',
    confirmLabel: 'Undo hire',
    confirm: (caseNumber, worker) => `Undo the hire for case "${caseNumber}" and return "${worker}" to matching?\n\nThe case's to-dos, medical/training records and application steps will be deleted (the worker's documents and the employer's data are kept). The worker goes back to the "Designated" list of this job order, the order reopens, and you can schedule an interview or hire again, or keep picking other workers. This cannot be undone.`,
    success: (caseNumber, worker, orderId) => `Undid the hire for case "${caseNumber}". "${worker}" is back in matching on job order #${orderId}.`,
    failed: 'Failed to undo the hire',
    errors: {
      forbidden: 'Only a system administrator can undo a hire.',
      bad_case: 'The case ID is not valid.',
      case_not_found: 'Case not found.',
      not_from_order: 'This case was not created by hiring from a job order, so it cannot be returned to matching. To remove it, use "Delete case".',
      deposit_paid: "This worker's employer deposit is recorded as paid. Cancel the deposit record first, then undo the hire.",
      server: 'Something went wrong. Please try again later.',
      origin: 'Please submit from this site.',
    },
  },
};

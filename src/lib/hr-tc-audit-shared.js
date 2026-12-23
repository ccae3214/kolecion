// 訓練中心操作紀錄的共用定義：不依賴資料庫，後端、畫面與測試都可以直接引用。

import { trainingCenterIdOf } from './hr-training-center-scope.js';

export const TC_AUDIT_ACTIONS = ['create', 'update', 'status', 'activate', 'deactivate', 'delete', 'register', 'enroll', 'unenroll', 'nudge'];
export const TC_AUDIT_ACTOR_KINDS = ['system_admin', 'training_center'];

export const TC_AUDIT_ACTION_ZH = {
  create: '新增', update: '編輯', status: '更新狀態', activate: '啟用', deactivate: '停用',
  delete: '刪除', register: '登記', enroll: '報名', unenroll: '取消報名', nudge: '催促',
};
export const TC_AUDIT_ACTION_EN = {
  create: 'Added', update: 'Edited', status: 'Status updated', activate: 'Activated', deactivate: 'Deactivated',
  delete: 'Deleted', register: 'Registered', enroll: 'Enrolled', unenroll: 'Enrollment cancelled', nudge: 'Reminder sent',
};
// 'enrollment-request' 為舊意願審核的操作紀錄標籤：入口已移除，標籤保留供歷史紀錄顯示。
export const TC_AUDIT_TYPE_ZH = {
  certification: '證照', teacher: '老師', course: '課程', unit: '課程單元', class: '班別', batch: '證照批次',
  'teacher-certification': '老師證照', enrollment: '學員報名', 'enrollment-payment': '學費收費', 'enrollment-nudge': '學員催促',
  'enrollment-request': '報名意願', 'payment-report': '繳費回報',
  attendance: '出席點名', 'completion-certificate': '結業證書', 'center-settings': '中心設定',
};
export const TC_AUDIT_TYPE_EN = {
  certification: 'Certification', teacher: 'Teacher', course: 'Course', unit: 'Course unit', class: 'Class', batch: 'Certification batch',
  'teacher-certification': 'Teacher certification', enrollment: 'Enrollment', 'enrollment-payment': 'Tuition payment', 'enrollment-nudge': 'Student reminder',
  'enrollment-request': 'Enrollment interest', 'payment-report': 'Tuition payment report',
  attendance: 'Attendance', 'completion-certificate': 'Completion certificate', 'center-settings': 'Center settings',
};
const BATCH_STATUS_EN = { preparing: 'Preparing', submitted: 'Submitted', issued: 'Issued' };

// 誰可以查看某個訓練中心的操作紀錄：
//   - 系統管理者（principal.role === 'admin'，包含 .env 設定的管理者與 admin_scope = 'system' 的會員）：所有訓練中心。
//   - 訓練中心帳號（role === 'training_center'，含子帳號）：只有所屬中心那一份
//     （子帳號的中心是 training_center_id、不是自己的 id，用 trainingCenterIdOf 取），看別的訓練中心不行。
// 仲介、雇主、工作者一律不能看。要放寬或改規則，只需要改這一個函式。
export const canViewTrainingCenterAudit = (principal, centerId) =>
  principal?.role === 'admin'
  || (principal?.role === 'training_center' && Number(trainingCenterIdOf(principal)) > 0
    && Number(trainingCenterIdOf(principal)) === Number(centerId));

// 中文敘述：「王小明系統管理員新增了…」或「A 訓練中心（訓練中心）新增了…」，與全站系統管理員操作紀錄的寫法一致。
export function tcAuditSummary(actorName, actorKind, phrase) {
  return `${actorName}${actorKind === 'training_center' ? '（訓練中心）' : '系統管理員'}${phrase}`.slice(0, 500);
}

// 英文敘述：用紀錄的欄位組出來，不需要翻譯儲存的中文文字（對象名稱維持使用者輸入的原樣）。
// detail 依類型存不同內容：證照批次是狀態代碼、學員報名是班別名稱、老師證照是證照名稱。
export function tcAuditSummaryEn(row) {
  const who = `${row.actor_name} (${row.actor_kind === 'training_center' ? 'training center' : 'system administrator'})`;
  const name = row.target_name ? `"${row.target_name}"` : '';
  const type = (TC_AUDIT_TYPE_EN[row.target_type] || row.target_type || 'item').toLowerCase();
  const detail = row.detail || '';
  if (row.target_type === 'enrollment') {
    const cls = detail ? ` ${row.action === 'unenroll' ? 'from' : 'in'} class "${detail}"` : '';
    return `${who} ${row.action === 'unenroll' ? 'cancelled the enrollment of' : 'enrolled'} worker ${name}${cls}`.trim();
  }
  if (row.target_type === 'enrollment-payment') {
    const cls = detail ? ` in class "${detail}"` : '';
    return `${who} updated the tuition payment record of worker ${name}${cls}`.trim();
  }
  if (row.target_type === 'enrollment-nudge') {
    const what = { tuition: 'a tuition payment reminder', consent: 'a consent-form reminder', documents: 'a missing-documents reminder' }[detail] || 'a study reminder';
    return `${who} sent ${what} to worker ${name}`.trim();
  }
  if (row.target_type === 'teacher-certification') {
    const cert = detail ? ` "${detail}"` : '';
    return row.action === 'delete'
      ? `${who} removed certification${cert} from teacher ${name}`.trim()
      : `${who} registered certification${cert} for teacher ${name}`.trim();
  }
  if (row.target_type === 'batch' && row.action === 'status') {
    return `${who} set the status of certification batch ${name} to ${BATCH_STATUS_EN[detail] || detail}`.trim();
  }
  const verb = { create: 'added', update: 'edited', status: 'updated', activate: 'activated', deactivate: 'deactivated', delete: 'deleted', register: 'registered', enroll: 'enrolled', unenroll: 'cancelled the enrollment of' }[row.action] || row.action;
  return `${who} ${verb} ${type} ${name}`.trim();
}

// 系統管理者發送工作者面試通知的英文對照。由 hr-translations.jsx 的 translateHrText 串接（已有的翻譯優先）。
export const ADMIN_INTERVIEW_EN = {
  '面試通知': 'Interview notice',
  '發送面試通知': 'Send interview notice',
  '發送中': 'Sending',
  '系統管理者': 'System administrator',
  '通知會直接發送給這位工作者的 LINE（沒綁 LINE 則寄 Email），時間以台灣時間為準。': 'The notice is sent directly to this worker on LINE (or by email if LINE is not linked). Times are in Taiwan time.',
  '面試時間（台灣時間）': 'Interview time (Taiwan time)',
  '面試方式': 'Interview method',
  'Kolecion 聊天室': 'Kolecion chat room',
  '工作者電話號碼': 'Worker phone number',
  '尚未填寫電話號碼': 'No phone number on file',
  '補充說明（連結、地點等，選填）': 'Details (link, location, etc., optional)',
  '請選擇面試方式。': 'Please choose an interview method.',
  '備註（選填）': 'Note (optional)',
  '面試時間格式不正確。': 'The interview time format is not valid.',
  '面試時間不能早於現在。': 'The interview time cannot be in the past.',
  '只有系統管理者可以發送面試通知。': 'Only system administrators can send interview notices.',
  '請選擇工作者。': 'Please choose a worker.',
  '找不到此工作者。': 'Worker not found.',
  '此工作者沒有可接收通知的 LINE 或 Email，未發送面試通知。': 'This worker has no LINE or email account that can receive notices, so no interview notice was sent.',
  '面試通知發送失敗，請稍後再試。': 'Could not send the interview notice. Please try again later.',
};

// 「發送面試通知：姓名」「已發送面試通知給「姓名」」
export function translateAdminInterviewPattern(text) {
  let match = text.match(/^發送面試通知：(.+)$/);
  if (match) return `Send interview notice: ${match[1]}`;
  match = text.match(/^已發送面試通知給「(.+)」$/);
  if (match) return `Interview notice sent to “${match[1]}”`;
  return null;
}

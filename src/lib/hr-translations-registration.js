// 註冊頁（Google 註冊）、等待審核提示、雇主需求單發文日提示、選填欄位收合區塊標題的英文對照。
// 由 hr-translations.jsx 的 translateHrText 串接使用（已有的翻譯優先，這裡只補新增文字）。
const ISSUE_DATE_HINT_EN = 'valid for 6+3 months from the issue date. If you have not received the approval letter yet, you can leave this blank, but please fill it in as soon as you get it.';

export const REGISTRATION_EN = {
  '預計月薪、工作天數、發文日（選填）': 'Expected monthly salary, work period and issue date (optional)',
  '使用 LINE 或 Google 確認身分，登入後選擇工作者、雇主或仲介類型送交審核。': 'Verify your identity with LINE or Google, then choose worker, employer, or agency membership and submit it for review.',
  '使用 LINE 或 Google 授權確認身分': 'Authorize with LINE or Google to verify your identity',
  '使用 Google 授權並繼續註冊': 'Authorize Google and continue registration',
  '審核需要一些時間，請耐心等候，不需要重複送出申請。': 'Review takes some time. Please be patient; there is no need to submit your application again.',
  '你是使用 Google 註冊，核准後不會收到 LINE 通知，請稍後回到這個頁面按「重新確認審核狀態」查看進度。': 'You registered with Google, so you will not receive a LINE notification when you are approved. Please come back to this page later and press “Check review status again” to see your progress.',
  '自發文日起 6+3 個月有效期限。還沒拿到核准函可先留空，拿到後請立刻補上。': `Valid for 6+3 months from the issue date. If you have not received the approval letter yet, you can leave this blank, but please fill it in as soon as you get it.`,
  '備註：自發文日起 6+3 個月有效期限。還沒拿到核准函可先留空，拿到後請立刻補上。': `Note: ${ISSUE_DATE_HINT_EN}`,
};

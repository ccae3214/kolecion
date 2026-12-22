// 雇主「需求與配對」需求單進度篩選的英文對照。由 hr-translations.jsx 的 translateHrText 串接使用（已有的翻譯優先）。
export const ORDER_FILTER_EN = {
  '需求單進度篩選': 'Filter orders by progress',
  '挑選／指定人選': 'Choose / designate candidates',
  '目前沒有符合的需求單。': 'No job orders match this progress.',
  '顯示全部需求單': 'Show all job orders',
  '張進行中需求單': 'active orders',
  '進行中需求單': 'Active orders',
  '這位雇主目前沒有進行中的需求單。': 'This employer has no active job orders.',
  '雇主可從所屬台灣仲介已認證的菲律賓仲介中，挑選符合工作類型的工作者。': 'The employer can choose workers of the right job type from Philippine agencies certified with their Taiwan agency.',
  '請挑選工作者': 'Choose workers',
  '需求已建立，請按「挑選人選」進入挑選區，從所屬仲介已認證的菲律賓仲介工作者中挑選。': 'Your order is created. Press “Choose candidates” to open the picking area and choose workers from the Philippine agencies certified with your Taiwan agency.',
  '挑選人選': 'Choose candidates',
  '挑選區': 'Picking area',
  '從下方人選中挑選合適的工作者，確認後可回到我的需求查看指定人選進度。': 'Choose suitable workers from the candidates below. After confirming, go back to My requests to follow the designated candidates.',
  '找不到這張需求單。': 'This job order could not be found.',
  '此需求單已進入面試或錄用階段，無法再挑選工作者。': 'This job order is already at the interview or hiring stage, so no more workers can be selected.',
  '全部收合': 'Collapse all',
  '全部展開': 'Expand all',
  '需求內容': 'Order details',
  '仲介與指定人選': 'Agencies & designated candidates',
  '進行中需求依目前分工處理；已額滿或取消只保留紀錄。': 'Open job orders are handled by the agencies currently assigned; filled or cancelled orders are kept as records only.',
  '需求追蹤與歷史': 'Request tracking & history',
  '面試時間（台灣時間）': 'Interview time (Taiwan time)',
  '確認安排': 'Confirm',
  '更改面試時間': 'Change interview time',
  '面試時間已安排。': 'The interview time has been scheduled.',
  '請選擇正確的面試日期與時間。': 'Please choose a valid interview date and time.',
  '安排面試失敗': 'Could not schedule the interview',
  '面試時間格式不正確。': 'The interview time is not in a valid format.',
  '錄用已取消（案件已刪除）': 'Hire cancelled (case deleted)',
  '已挑選人選，接著可安排面試。': 'You picked the candidate. You can now schedule an interview.',
};

// 「面試時間：2027/01/05 14:00（台灣時間）」
export function translateInterviewTimePattern(text) {
  const match = text.match(/^面試時間：(.+)（台灣時間）$/);
  return match ? `Interview: ${match[1]} (Taiwan time)` : null;
}

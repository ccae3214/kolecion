// 菲律賓仲介審核自己仲介的新進工作者：畫面、錯誤與工作起點文字的英文翻譯。
export const PH_REVIEW_EN = {
  '新進工作者待審核': 'New workers awaiting review',
  '以下是註冊時選了你的機構、等待你確認的人。核准後才會成為你的工作者。': 'These people chose your agency when registering and are waiting for your confirmation. They become your workers only after you approve them.',
  '讀取中…': 'Loading…',
  '（未填姓名）': '(no name)',
  'LINE 登入': 'LINE login',
  'Google 登入': 'Google login',
  '申請日期': 'Applied on',
  '核准': 'Approve',
  '退回': 'Decline',
  '退回申請': 'Decline request',
  '已核准，這位工作者已加入你的工作者名單。': 'Approved. This worker has been added to your worker list.',
  '已退回申請。': 'Request declined.',
  '操作失敗。': 'The action failed.',
  '操作失敗，請稍後再試。': 'The action failed. Please try again later.',
  '無法讀取新進工作者申請。': 'Could not load new worker requests.',
  '請從本站提交資料。': 'Please submit from this site.',
  // 錯誤訊息（API）
  '只有菲律賓仲介的員工可以審核新進工作者。': 'Only Philippine agency staff can review new workers.',
  '請選擇核准或退回。': 'Please choose approve or decline.',
  '申請編號不正確。': 'The request number is not valid.',
  '找不到這筆申請，可能已經由其他人處理完成。': 'This request could not be found. Someone else may have already handled it.',
  '你的仲介機構已停用，無法核准新進工作者。': 'Your agency has been deactivated, so you cannot approve new workers.',
  // 工作起點
  '審核新進工作者': 'Review new workers',
  '有人註冊時選了你的機構，核准後對方才會成為你的工作者並開始填履歷；不認識的人可以退回。': 'Someone chose your agency when registering. They become your worker and can start their resume only after you approve; decline anyone you do not recognize.',
  '位新進工作者待審核': 'new workers to review',
};

// 含姓名的確認視窗文字。
export function translatePhReviewPattern(text) {
  const approve = /^核准「(.*)」成為你的工作者？核准後對方可以開始填寫履歷與上傳文件。$/.exec(text);
  if (approve) return `Approve "${approve[1]}" as your worker? Once approved they can start filling in their resume and uploading documents.`;
  const reject = /^退回「(.*)」的申請？對方的註冊會被移除並收到通知，之後可重新註冊。$/.exec(text);
  if (reject) return `Decline the request from "${reject[1]}"? Their registration will be removed and they will be notified; they can register again later.`;
  return null;
}

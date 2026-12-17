// 費用與請款/案件費用相關英文對照（供 admin audit summary 翻譯）。
const CASE_FEE_TYPE_EN = {
  '認證費': 'Certification fee',
  '中文訓練費（Kolecion）': 'Chinese training fee (Kolecion)',
  'CAV訓練費（Q8）': 'CAV training fee (Q8)',
  '體檢費（第一次）': 'Medical exam (first)',
  '體檢費（複檢）': 'Medical exam (recheck)',
  'Placement fee': 'Placement fee',
};
const feeTypeEn = text => CASE_FEE_TYPE_EN[text] || text;

export function translateBillingPattern(text) {
  // `${actorName}系統管理員${phrase}`
  const actor = text.match(/^(.*)系統管理員(.+)$/);
  if (!actor) return '';
  const who = actor[1];
  const phrase = actor[2];
  let tail = '';
  let m;
  if ((m = phrase.match(/^依職類建立(\d+) 筆案件費用$/))) tail = `created ${m[1]} default case fee${m[1] === '1' ? '' : 's'} by job type`;
  else if ((m = phrase.match(/^新增案件費用「(.+)」(.+)$/))) tail = `added case fee "${feeTypeEn(m[1])}" ${m[2]}`;
  else if ((m = phrase.match(/^更新案件費用「(.+)」$/))) tail = `updated case fee "${feeTypeEn(m[1])}"`;
  else if ((m = phrase.match(/^批次更新(\d+) 筆案件費用的收款狀態$/))) tail = `bulk-updated payment status for ${m[1]} case fee${m[1] === '1' ? '' : 's'}`;
  else if ((m = phrase.match(/^作廢案件費用「(.+)」$/))) tail = `voided case fee "${feeTypeEn(m[1])}"`;
  else if ((m = phrase.match(/^刪除案件費用「(.+)」$/))) tail = `deleted case fee "${feeTypeEn(m[1])}"`;
  else return '';
  return `${who} (admin) ${tail}`;
}

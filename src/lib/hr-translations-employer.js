// 雇主補充資料、家庭成員、被照顧人、月薪的英文對照。
// 由 hr-translations.jsx 的 translateHrText 串接使用（已有的翻譯優先，這裡只補新增文字）。
import {
  CARE_RELATION_OPTIONS, DORM_OPTIONS, FAMILY_RELATION_OPTIONS, GENDER_OPTIONS, HEALTH_CONDITION_OPTIONS, MESSAGES, CARE_CONDITIONS_MESSAGE,
} from '@/lib/hr-employer-profile';

// 選項文字依 key 對照，這樣修改選項時不會漏掉翻譯（hr-employer-profile 測試會檢查每個選項都有英文）。
export const OPTION_EN = {
  gender: { male: 'Male', female: 'Female' },
  family: {
    spouse: 'Spouse', father: 'Father', mother: 'Mother', child: 'Child', grandparent: 'Grandparent',
    sibling: 'Sibling', parent_in_law: 'Parent-in-law', other: 'Other',
  },
  care: { self: 'The employer' },
  health: {
    healthy: 'Healthy, no special care needs', bedridden: 'Bedridden', mobility_aid: 'Uses a wheelchair or walker',
    transfer: 'Needs help with transfers or turning', dementia: 'Dementia', stroke: 'Stroke or physical disability',
    tube_care: 'Tube care (nasogastric tube, catheter, etc.)', infection_control: 'Needs infection-control care',
    night_care: 'Needs overnight care', newborn: 'The care recipient is a newborn',
    share_room: 'Must share a room with the care recipient', other: 'Other (describe below)',
  },
  dorm: { yes: 'Dormitory provided', no: 'No dormitory' },
};

const fromOptions = (options, english) => Object.fromEntries(options.map(([key, label]) => [label, english[key]]));

export const EMPLOYER_PROFILE_EN = {
  ...fromOptions(GENDER_OPTIONS, OPTION_EN.gender),
  ...fromOptions(FAMILY_RELATION_OPTIONS, OPTION_EN.family),
  ...fromOptions(CARE_RELATION_OPTIONS.filter(([key]) => key === 'self'), OPTION_EN.care),
  ...fromOptions(HEALTH_CONDITION_OPTIONS, OPTION_EN.health),
  ...fromOptions(DORM_OPTIONS, OPTION_EN.dorm),

  // 雇主補充資料
  '性別': 'Gender', '年齡': 'Age', '歲': 'yrs', '電話': 'Phone', '地址': 'Address',
  '公司或機構請填負責人的性別與年齡。': 'For a company or organization, enter the responsible person’s gender and age.',
  '家庭成員': 'Household members',
  '家庭看護與家庭幫傭雇主必填，請列出同住或需要照顧的家人。': 'Required for home care and domestic helper employers. List the family members who live with you or need care.',
  '無其他同住家人（獨居）': 'No other household members (lives alone)',
  '關係': 'Relationship', '同住': 'Lives in household', '移除': 'Remove', '新增家庭成員': 'Add household member',
  '統一編號': 'Business registration number', '負責人姓名': 'Responsible person',
  '工廠登記證號': 'Factory registration number', '工作地點地址': 'Workplace address',
  '是否提供宿舍': 'Dormitory provided?', '宿舍地址': 'Dormitory address',
  '編輯雇主資料': 'Edit employer details',
  // 台灣仲介代雇主操作
  '代雇主操作': 'Act for employer', '代操作': 'Act for employer', '選擇雇主': 'Select employer',
  '請選擇所屬雇主': 'Select one of your employers', '目前尚無所屬雇主。': 'No employers under your agency yet.',
  '上傳雇主文件': 'Upload employer documents', '查看雇主操作紀錄': 'View employer activity log', '收起操作紀錄': 'Hide activity log',
  '代雇主編輯需求': 'Edit order for employer', '代雇主刪除需求': 'Delete order for employer',
  '這位雇主目前還沒有需求單。': 'This employer has no job orders yet.',
  '選一位自己機構所屬的雇主，幫他建立／編輯／刪除需求單；選工、面試、錄用在下方需求單的「代雇主處理進度」操作，雇主文件在「更多」→「文件」上傳。所有代操作都會留下操作紀錄。': 'Select an employer under your agency to create, edit or delete job orders for them. Picking workers, interviews and hiring are under “Act for employer” on each order below; employer documents are uploaded under More → Documents. All actions taken for an employer are logged.',
  '安養機構': 'Nursing home',

  // 管理者刪除仲介機構
  '找不到仲介機構。': 'Agency not found.',
  '僅系統管理者可刪除雇主、工作者、案件與仲介機構。': 'Only system administrators can delete employers, workers, cases and agencies.',

  // 被照顧人
  '被照顧人': 'Care recipient',
  '被照顧人的個人資訊，只供工作者了解被照顧者的身體狀況，以及所屬仲介辦理案件使用。為保護隱私，不需填寫被照顧人的全名或病歷資料。': 'The care recipient’s personal information is used only so that workers can understand the care recipient’s health condition, and by the responsible agencies to handle the case. To protect privacy, do not enter the care recipient’s full name or medical records.',
  '被照顧人與雇主的關係': 'Care recipient’s relationship to the employer',
  '被照顧人年紀': 'Care recipient’s age', '被照顧人月份（選填）': 'Care recipient’s age in months (optional)', '未滿 1 歲請填 0 歲，並選擇月份': 'For a child under 1 year old, enter 0 years and choose the months', '被照顧人性別': 'Care recipient’s gender',
  '被照顧人身體狀況（可複選）': 'Care recipient’s health condition (select all that apply)',
  '被照顧人身體狀況（可複選，至少一項）': 'Care recipient’s health condition (select at least one)',
  '請至少勾選一項身體狀況。': 'Select at least one health condition.',
  '診斷或身體狀況補充說明': 'Diagnosis or additional health details',

  // 需求單工作天數與發文日
  '工作天數（選填）': 'Work period (optional)', '工作天數': 'Work period', '工作天數：': 'Work period: ', '個月': 'months', '日': 'days', '最多 36 個月 + 0 日': 'Up to 36 months + 0 days',
  '發文日（選填）': 'Issue date (optional)', '發文日': 'Issue date', '發文日：': 'Issue date: ',
  '備註：自發文日起 6+3 個月有效期限': 'Note: valid for 6+3 months from the issue date',
  '自發文日起 6+3 個月有效期限': 'Valid for 6+3 months from the issue date',

  // 需求單月薪
  '預計月薪（新臺幣，選填）': 'Expected monthly salary (NTD, optional)', '預計月薪': 'Expected monthly salary',

  // 伺服器與表單驗證訊息（來源：hr-employer-profile.js 的 MESSAGES）
  [MESSAGES.contact]: 'Enter the employer’s phone number and address.',
  [MESSAGES.gender]: 'Home care and domestic helper employers must select a gender.',
  [MESSAGES.age]: 'Home care and domestic helper employers must enter a valid age (18 to 120).',
  [MESSAGES.family]: 'Home care and domestic helper employers must list household members or select “lives alone”.',
  [MESSAGES.familyRow]: 'Household member details are incomplete. Enter each member’s relationship, age and gender.',
  [MESSAGES.company]: 'Factory employers must enter the business registration number and responsible person.',
  [MESSAGES.care]: 'Home care and domestic helper job orders require the care recipient’s relationship, age, gender and health condition.',
  [MESSAGES.workPeriod]: 'The work period is not valid. Choose 0 to 36 months and 0 to 30 days, up to a maximum of 36 months + 0 days.',
  [MESSAGES.issueDate]: 'The issue date is not valid. Please select the date again.',
  [MESSAGES.salary]: 'The monthly salary is not valid. Enter a whole number from 1 to 1,000,000.',
  [CARE_CONDITIONS_MESSAGE]: 'Select at least one health condition for the care recipient.',
};

const CARE_FIELD_EN = { 關係: 'relationship', 年紀: 'age', 性別: 'gender', 身體狀況: 'health condition' };
const AGENCY_BLOCKERS_EN = { 成員帳號: 'member accounts', 待審申請: 'pending applications', 工作者: 'workers', 雇主: 'employers', 需求單: 'job orders' };

// 提醒清單上的組合字串，例如「待補：性別、年齡」。逐項翻譯後再組回去；找不到的項目保留原文。
export function translateEmployerPattern(text, translate) {
  const agencyBlockers = text.match(/^此仲介機構還有(.+)，請先移轉或刪除後再刪除機構；若只是暫停使用，請改用「停用」。$/);
  if (agencyBlockers) {
    const items = agencyBlockers[1].split('、').map(item => AGENCY_BLOCKERS_EN[item] || translate(item)).join(', ');
    return `This agency still has ${items}. Transfer or delete them before deleting the agency. To pause it instead, use “Inactive”.`;
  }
  const agencyConfirm = text.match(/^確定刪除仲介機構「(.+)」？機構資料、認證紀錄與機構聊天室會一併刪除（仍有成員、工作者、雇主或需求單的機構無法刪除）。此操作無法復原。$/);
  if (agencyConfirm) return `Delete agency “${agencyConfirm[1]}”? Its profile, certifications and agency chat room will be deleted too (an agency that still has members, workers, employers or job orders cannot be deleted). This cannot be undone.`;
  const agencyDeleted = text.match(/^已刪除仲介機構「(.+)」$/);
  if (agencyDeleted) return `Deleted agency “${agencyDeleted[1]}”`;
  // 錄用／未錄用確認框與結果訊息（含工作者姓名、案件編號）。
  const hiredCase = text.match(/^已錄用 (.+)，已建立案件 (\S+)。可到「來台程序」追蹤辦件。$/);
  if (hiredCase) return `Hired ${hiredCase[1]}. Case ${hiredCase[2]} has been created; follow it in “Taiwan application process”.`;
  const hired = text.match(/^已錄用 (.+)。$/);
  if (hired) return `Hired ${hired[1]}.`;
  const rejected = text.match(/^已將 (.+) 標記為未錄用。$/);
  if (rejected) return `Marked ${rejected[1]} as not hired.`;
  const confirmHire = text.match(/^確認錄用 (.+)？$/);
  if (confirmHire) return `Hire ${confirmHire[1]}?`;
  const confirmReject = text.match(/^確認未錄用 (.+)？$/);
  if (confirmReject) return `Mark ${confirmReject[1]} as not hired?`;
  // 站內確認框的句子（確認框不在會員頁的自動翻譯範圍內，呼叫端用 translateHrText 先翻好）。
  const withdraw = text.match(/^撤回「(.+)」的指定？只會撤回尚未安排面試的指定，工作者資料與紀錄都會保留。$/);
  if (withdraw) return `Withdraw the designation for “${withdraw[1]}”? Only designations without an interview can be withdrawn; worker records are kept.`;
  const deleteOrder = text.match(/^確定刪除需求單 #(\d+)？刪除後無法復原。$/);
  if (deleteOrder) return `Delete job order #${deleteOrder[1]}? This cannot be undone.`;
  const certPair = text.match(/^確定(解除|撤回)「(.+) ⇄ (.+)」？$/);
  if (certPair) return `${certPair[1] === '解除' ? 'Revoke' : 'Withdraw'} the certification between “${certPair[2]}” and “${certPair[3]}”?`;
  const certWith = text.match(/^確定解除與「(.+)」的認證？解除後雙方不能再安排新的面試、錄用或辦件。$/);
  if (certWith) return `Revoke the certification with “${certWith[1]}”? Neither side can arrange new interviews, hires or casework afterwards.`;
  const deleteNamed = text.match(/^確定刪除「(.+)」？此操作無法復原。$/);
  if (deleteNamed) return `Delete “${deleteNamed[1]}”? This cannot be undone.`;
  // 錄用時系統自動寫入的備註（存在資料庫，顯示在來台程序與案件備註）。
  const autoFilled = text.match(/^由需求單 #(\d+) 面試錄用自動帶入$/);
  if (autoFilled) return `Filled in automatically from the hire on job order #${autoFilled[1]}`;
  const hiredFrom = text.match(/^由需求單 #(\d+) 面試錄用$/);
  if (hiredFrom) return `Hired from job order #${hiredFrom[1]}`;
  const profileGaps = text.match(/^另有 (\d+) 項機構資料待補$/);
  if (profileGaps) return `${profileGaps[1]} agency profile item${profileGaps[1] === '1' ? '' : 's'} still missing`;
  const careMissing = text.match(/^請填寫被照顧人的(.+)。$/);
  if (careMissing) return `Please enter the care recipient’s ${careMissing[1].split('、').map(item => CARE_FIELD_EN[item] || translate(item)).join(', ')}.`;
  const missing = text.match(/^待補：(.+)$/);
  if (missing) return `Missing: ${missing[1].split('、').map(item => translate(item)).join(', ')}`;
  const employer = text.match(/^(.+) · 基本資料未完成$/);
  if (employer) return `${employer[1]} · Basic details incomplete`;
  const worker = text.match(/^(.+) · 履歷尚未完成$/);
  if (worker) return `${worker[1]} · Resume incomplete`;
  return '';
}

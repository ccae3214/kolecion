// Payload 欄位白名單（第四輪第 11 項）：挑選清單與工作者端只下需要的欄位，
// 個資（電話／email／生日／地址／家人／宗教／健康旗標）與內部備註不進瀏覽器。
// 純函式、不 import '@/…'，node:test 可直接測試。

// 雇主挑選前可看的工作者欄位：媒合判斷需要的（職類、國籍、技能與經驗），
// 不含聯絡方式與身分個資；錄用建立案件後，雇主才由案件工作者列拿到完整履歷。
export const PICKLIST_WORKER_FIELDS = [
  'id', 'name', 'nationality', 'job_preference', 'agency_id', 'status', 'has_photo',
  // 配對媒合（第 15 項）：分數與理由代碼、文件統計、訓練狀態——媒合判斷用，不含個資。
  'match_score', 'match_reasons', 'doc_approved', 'doc_total', 'doc_returned', 'training_status',
];
export const PICKLIST_RESUME_FIELDS = [
  'referenceNo', 'gender', 'height', 'weight', 'maritalStatus',
  'educationLevels', 'education', 'coursesCompleted',
  'languageOptions', 'languages',
  'cookingSkills', 'applianceOptions', 'applianceSkills', 'childcareSkills',
  'experienceNewborn', 'experienceChildren', 'experienceElderly', 'experienceDisabled',
  'petExperience', 'willingToWorkWithPets', 'workedAbroad', 'overseasWorkDetails',
  'employmentHistory', 'employmentExperiences', 'overseasExperiences', 'hobby',
];

const pick = (row, fields) => Object.fromEntries(
  fields.filter(field => row && row[field] !== undefined).map(field => [field, row[field]]),
);

export function picklistWorker(row) {
  if (!row) return row;
  return {
    ...pick(row, PICKLIST_WORKER_FIELDS),
    resume_profile: pick(row.resume_profile || {}, PICKLIST_RESUME_FIELDS),
    profile_limited: true,
  };
}

// 工作者端看雇主：只給名稱與類型（雇主電話／地址／email／備註／家庭資料不下工作者端）。
export const WORKER_VIEW_EMPLOYER_FIELDS = ['id', 'name', 'employer_type', 'agency_id', 'status'];
export function workerViewEmployer(row) {
  if (!row) return row;
  return { ...pick(row, WORKER_VIEW_EMPLOYER_FIELDS), employer_profile: {} };
}

// 工作者端看案件：拿掉內部備註與指派業務等內部欄位，其餘進度欄位保留。
export const WORKER_VIEW_CASE_DROP_FIELDS = ['notes', 'assigned_member_id', 'assigned_member_name'];
export function workerViewCase(row) {
  if (!row) return row;
  const out = { ...row };
  for (const field of WORKER_VIEW_CASE_DROP_FIELDS) delete out[field];
  return out;
}

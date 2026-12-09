// 挑人階段（菲律賓仲介推薦、雇主挑選、代雇主挑選、履歷照片可看範圍）的職類比對。
// 「家庭看護」與「家庭幫傭」兩種證照相近，挑人時可以互挑；其他職類只能挑同職類。
// 這只限於挑人階段：到台灣後不能轉換職類，案件的職類以需求單為準。
export const INTERCHANGEABLE_PICK_JOB_TYPES = Object.freeze(['家庭看護', '家庭幫傭']);

const clean = value => String(value ?? '').trim();

// 需求單職類可以挑的工作者意向清單；沒有職類時回傳空陣列（什麼都挑不到）。
export function pickableWorkerJobTypes(orderJobType) {
  const type = clean(orderJobType);
  if (!type) return [];
  return INTERCHANGEABLE_PICK_JOB_TYPES.includes(type) ? [...INTERCHANGEABLE_PICK_JOB_TYPES] : [type];
}

export function workerJobTypeMatchesOrder(workerJobPreference, orderJobType) {
  const preference = clean(workerJobPreference);
  return Boolean(preference) && pickableWorkerJobTypes(orderJobType).includes(preference);
}

// SQL 版：workerColumn、orderColumn 只能是程式內寫死的欄位名稱（例如 'w.job_preference'、'o.job_type'），不可放使用者輸入。
export function jobTypeMatchSql(workerColumn, orderColumn) {
  const list = INTERCHANGEABLE_PICK_JOB_TYPES.map(type => `'${type}'`).join(',');
  return `(${workerColumn}=${orderColumn} OR (${workerColumn} IN (${list}) AND ${orderColumn} IN (${list})))`;
}

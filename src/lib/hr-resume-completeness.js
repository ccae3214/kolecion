// 工作者履歷是否填寫完整：哪些必填資料還沒填。提醒鈴鐺與管理者的工作者清單共用同一份規則。
export const WORKER_RESUME_FIELDS = [
  ['birthDate', '出生日期'],
  ['gender', '性別'],
  ['birthplace', '出生地'],
  ['address', '地址'],
  ['height', '身高'],
  ['weight', '體重'],
  ['maritalStatus', '婚姻狀況'],
  ['educationLevels', '教育程度'],
  ['languageOptions', '語言能力'],
  ['workedAbroad', '是否曾在海外工作'],
];

export function isFilled(value) {
  return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && String(value).trim() !== '';
}

export function hasLanguageInfo(profile) {
  if (isFilled(profile.languageOptions)) return true;
  const legacy = String(profile.languages || '').trim();
  if (!legacy) return false;
  try {
    const parsed = JSON.parse(legacy);
    return parsed && typeof parsed === 'object' ? Object.keys(parsed).length > 0 : isFilled(parsed);
  } catch {
    return true;
  }
}

// 這位工作者還缺哪些資料（中文欄位名稱）；空陣列代表完整。
// has_photo 由伺服器附上（照片加密存放，清單不帶照片本身）；明確是 false 才算沒照片，沒帶這個欄位就不判斷。
export function workerMissingFields(worker) {
  const profile = worker?.resume_profile || {};
  return [
    ...(!isFilled(worker?.nationality) ? ['國籍'] : []),
    ...(!isFilled(worker?.phone) ? ['聯絡電話'] : []),
    ...(!isFilled(worker?.job_preference) ? ['工作意向'] : []),
    ...(worker?.has_photo === false ? ['履歷照片'] : []),
    ...WORKER_RESUME_FIELDS.filter(([field]) => !(
      field === 'educationLevels' ? isFilled(profile.educationLevels || profile.education)
        : field === 'languageOptions' ? hasLanguageInfo(profile)
          : isFilled(profile[field])
    )).map(([, label]) => label),
  ];
}

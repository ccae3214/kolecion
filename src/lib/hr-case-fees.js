// 案件費用紀錄（僅系統管理員）：認證費、中文訓練費、體檢費、複檢費、Placement fee。
// 幣別一律為菲律賓披索（PHP）。工人與雇主的頁面與 API 完全不會讀到這份資料。
export const FAMILY_JOB_TYPES = ['家庭看護', '家庭幫傭'];
export const FACTORY_JOB_TYPES = ['工廠技術工'];

export const CASE_FEE_TYPES = ['certification_fee', 'chinese_training_fee', 'medical_first', 'medical_recheck', 'placement_fee'];
export const CASE_FEE_PAYER = {
  certification_fee: 'employer',
  chinese_training_fee: 'worker',
  medical_first: 'worker',
  medical_recheck: 'worker',
  placement_fee: 'worker',
};
export const CASE_FEE_DEFAULT_AMOUNT = {
  certification_fee: 6000,
  chinese_training_fee: 20000,
  medical_first: 4000,
  medical_recheck: 2000,
  placement_fee: 60000,
};
export const CASE_FEE_LABELS = {
  zh: { certification_fee: '認證費', chinese_training_fee: '中文訓練費（Kolecion）', medical_first: '體檢費（第一次）', medical_recheck: '體檢費（複檢）', placement_fee: 'Placement fee' },
  en: { certification_fee: 'Certification fee', chinese_training_fee: 'Chinese training fee (Kolecion)', medical_first: 'Medical exam (first)', medical_recheck: 'Medical exam (recheck)', placement_fee: 'Placement fee' },
};
export const CASE_FEE_ERRORS = {
  forbidden: '只有系統管理員可以管理案件費用。', bad_body: '請求內容不正確。', bad_case: '找不到此案件。', bad_fee: '找不到此費用紀錄。',
  bad_type: '請選擇費用項目。', bad_amount: '金額不正確，請輸入大於 0、最多 10,000,000 的數字（PHP）。', bad_date: '日期格式不正確。',
  note_long: '備註太長（最多 300 字）。', bad_action: '不支援的操作。', reason_required: '請填寫作廢原因。', reason_long: '作廢原因太長（最多 300 字）。', already_void: '已經作廢。', server: '伺服器發生錯誤，請稍後再試。',
};

export const isFamilyJobType = jobType => FAMILY_JOB_TYPES.includes(String(jobType || ''));

// 這個職類預設要建立哪些費用。家庭類的 Placement fee 不一定，不預設；工廠才有 6 萬。
export function defaultFeePlan(jobType) {
  const type = String(jobType || '');
  const types = isFamilyJobType(type)
    ? ['certification_fee', 'chinese_training_fee', 'medical_first']
    : FACTORY_JOB_TYPES.includes(type)
      ? ['chinese_training_fee', 'medical_first', 'placement_fee']
      : ['chinese_training_fee', 'medical_first'];
  return types.map(feeType => ({ feeType, payer: CASE_FEE_PAYER[feeType], amount: CASE_FEE_DEFAULT_AMOUNT[feeType] }));
}

// 新增單筆時的預設金額：家庭類的 Placement fee 沒有預設，其餘依項目。
export function defaultAmountFor(feeType, jobType) {
  if (feeType === 'placement_fee' && !FACTORY_JOB_TYPES.includes(String(jobType || ''))) return null;
  return CASE_FEE_DEFAULT_AMOUNT[feeType] ?? null;
}

export function parseFeeAmount(value) {
  const text = String(value ?? '').replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return amount > 0 && amount <= 10000000 ? amount : null;
}

const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
export const MAX_FEE_REASON_LENGTH = 300;

// 驗證並整理輸入；回傳 { value } 或 { code }。
export function normalizeFeeInput(input, { partial = false } = {}) {
  const body = input && typeof input === 'object' ? input : {};
  const value = {};
  if (!partial || body.feeType !== undefined) {
    if (!CASE_FEE_TYPES.includes(body.feeType)) return { code: 'bad_type' };
    value.feeType = body.feeType;
    value.payer = CASE_FEE_PAYER[body.feeType];
  }
  if (!partial || body.amount !== undefined) {
    const amount = parseFeeAmount(body.amount);
    if (amount === null) return { code: 'bad_amount' };
    value.amount = amount;
  }
  if (body.status !== undefined) {
    if (!['unpaid', 'paid'].includes(body.status)) return { code: 'bad_action' };
    value.status = body.status;
  }
  if (body.paidOn !== undefined && body.paidOn !== null && body.paidOn !== '') {
    if (!validDate(String(body.paidOn))) return { code: 'bad_date' };
    value.paidOn = String(body.paidOn);
  } else if (body.paidOn === '' || body.paidOn === null) value.paidOn = null;
  if (body.note !== undefined) {
    const note = String(body.note || '').trim();
    if (note.length > 300) return { code: 'note_long' };
    value.note = note;
  }
  return { value };
}

// 作廢原因：必填。回傳 { value } 或 { code }。
export function normalizeFeeVoidInput(input) {
  const body = input && typeof input === 'object' ? input : {};
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id <= 0) return { code: 'bad_fee' };
  const reason = String(body.reason || '').trim();
  if (!reason) return { code: 'reason_required' };
  if (reason.length > MAX_FEE_REASON_LENGTH) return { code: 'reason_long' };
  return { value: { id, reason } };
}

export function summarizeFees(rows) {
  const out = { total: 0, paid: 0, outstanding: 0, byPayer: { employer: { total: 0, paid: 0, outstanding: 0 }, worker: { total: 0, paid: 0, outstanding: 0 } } };
  for (const row of rows || []) {
    if (row?.voided_at) continue;
    const amount = Number(row.amount) || 0;
    const paid = row.status === 'paid';
    const bucket = out.byPayer[row.payer];
    out.total += amount;
    if (paid) out.paid += amount; else out.outstanding += amount;
    if (bucket) { bucket.total += amount; if (paid) bucket.paid += amount; else bucket.outstanding += amount; }
  }
  return out;
}

export const formatPeso = amount => `₱${Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export const isAdminPrincipal = principal => principal?.role === 'admin';

import { formatMoney } from './hr-money.js';

// 案件費用紀錄（僅系統管理員）：認證費、中文訓練費、體檢費、複檢費、Placement fee。
// 幣別一律為菲律賓披索（PHP）。工人與雇主的頁面與 API 完全不會讀到這份資料。
export const FAMILY_JOB_TYPES = ['家庭看護', '家庭幫傭'];
export const FACTORY_JOB_TYPES = ['工廠技術工'];

export const CASE_FEE_TYPES = ['certification_fee', 'chinese_training_fee', 'cav_training_fee', 'medical_first', 'medical_recheck', 'placement_fee'];
export const CASE_FEE_PAYER = {
  certification_fee: 'employer',
  chinese_training_fee: 'worker',
  cav_training_fee: 'worker',
  medical_first: 'worker',
  medical_recheck: 'worker',
  placement_fee: 'worker',
};
// Currency is derived by fee type (no DB column). Employer certification fee is TWD; others are PHP.
export const CASE_FEE_CURRENCY = {
  certification_fee: 'TWD',
  chinese_training_fee: 'PHP',
  cav_training_fee: 'PHP',
  medical_first: 'PHP',
  medical_recheck: 'PHP',
  placement_fee: 'PHP',
};
export const CASE_FEE_DEFAULT_AMOUNT = {
  certification_fee: 6000,
  chinese_training_fee: 20000,
  cav_training_fee: 29000,
  medical_first: 4000,
  medical_recheck: 2000,
  placement_fee: 60000,
};
export const CASE_FEE_LABELS = {
  zh: { certification_fee: '認證費', chinese_training_fee: '中文訓練費（Kolecion）', cav_training_fee: 'CAV訓練費（Q8）', medical_first: '體檢費（第一次）', medical_recheck: '體檢費（複檢）', placement_fee: 'Placement fee' },
  en: { certification_fee: 'Certification fee', chinese_training_fee: 'Chinese training fee (Kolecion)', cav_training_fee: 'CAV training fee (Q8)', medical_first: 'Medical exam (first)', medical_recheck: 'Medical exam (recheck)', placement_fee: 'Placement fee' },
};
export const CASE_FEE_ERRORS = {
  forbidden: '只有系統管理員可以管理案件費用。', bad_body: '請求內容不正確。', bad_case: '找不到此案件。', bad_fee: '找不到此費用紀錄。',
  bad_type: '請選擇費用項目。', bad_amount: '金額不正確，請輸入大於 0、最多 10,000,000 的數字。', bad_date: '日期格式不正確。',
  note_long: '備註太長（最多 300 字）。', bad_action: '不支援的操作。', bad_month: '月份格式不正確，請用 YYYY-MM（例如 2026-03）。', reason_required: '請填寫作廢原因。', reason_long: '作廢原因太長（最多 300 字）。', already_void: '已經作廢。', server: '伺服器發生錯誤，請稍後再試。',
};

export const isFamilyJobType = jobType => FAMILY_JOB_TYPES.includes(String(jobType || ''));

// 這個職類預設要建立哪些費用。家庭類的 Placement fee 不一定，不預設；工廠才有 6 萬。
// Default fee plan by job type.
// 家庭看護/家庭幫傭: certification + CAV training fee (Q8, 29,000 PHP) + Kolecion Chinese training (20,000 PHP) + medical first. No placement fee.
// 其他職類（含工廠/未分類）: Chinese training (20,000 PHP) + medical first + placement/handling fee (60,000 PHP).
export function defaultFeePlan(jobType) {
  const type = String(jobType || '');
  const types = isFamilyJobType(type)
    ? ['certification_fee', 'cav_training_fee', 'chinese_training_fee', 'medical_first']
    : ['chinese_training_fee', 'medical_first', 'placement_fee'];
  return types.map(feeType => ({ feeType, payer: CASE_FEE_PAYER[feeType], amount: defaultAmountFor(feeType, type) }));
}

// Default amount by fee type + job type.
// 家庭看護/家庭幫傭: CAV訓練費(Q8) 29,000 PHP + Kolecion中文訓練費 20,000 PHP。
// 其他職類: 中文訓練費 20,000 PHP。
// placement fee（辦件費）: 非家庭類 60,000 PHP；家庭類不帶入。
export function defaultAmountFor(feeType, jobType) {
  const type = String(jobType || '');
  if (feeType === 'placement_fee') return isFamilyJobType(type) ? null : (CASE_FEE_DEFAULT_AMOUNT.placement_fee ?? 60000);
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

// 批次更新（同一案件）：全部或指定 id 標為已收／未收，可指定同一收款日。
export function normalizeFeeBatchInput(input) {
  const body = input && typeof input === 'object' ? input : {};
  const caseId = Number(body.caseId);
  if (!Number.isSafeInteger(caseId) || caseId <= 0) return { code: 'bad_case' };
  const status = body.status;
  if (!['unpaid', 'paid'].includes(status)) return { code: 'bad_action' };
  let ids = null;
  if (body.ids !== undefined && body.ids !== null) {
    if (!Array.isArray(body.ids) || body.ids.length > 500) return { code: 'bad_body' };
    ids = body.ids.map(id => Number(id));
    if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return { code: 'bad_body' };
  }
  let paidOn = null;
  if (status === 'paid' && body.paidOn !== undefined && body.paidOn !== null && body.paidOn !== '') {
    if (!validDate(String(body.paidOn))) return { code: 'bad_date' };
    paidOn = String(body.paidOn);
  }
  return { value: { caseId, status, ids, paidOn } };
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
  const out = {
    total: 0, paid: 0, outstanding: 0,
    byPayer: { employer: { total: 0, paid: 0, outstanding: 0 }, worker: { total: 0, paid: 0, outstanding: 0 } },
    byCurrency: { TWD: { total: 0, paid: 0, outstanding: 0 }, PHP: { total: 0, paid: 0, outstanding: 0 } },
    // 雇主／工人分攤要分幣別：認證費（雇主）是 TWD、其餘（工人）是 PHP，
    // byPayer 直接相加會把兩種幣別混在一起，只能當舊介面保留，UI 用 byPayerCurrency。
    byPayerCurrency: {
      employer: { TWD: { total: 0, paid: 0, outstanding: 0 }, PHP: { total: 0, paid: 0, outstanding: 0 } },
      worker: { TWD: { total: 0, paid: 0, outstanding: 0 }, PHP: { total: 0, paid: 0, outstanding: 0 } },
    },
  };
  for (const row of rows || []) {
    if (row?.voided_at) continue;
    const amount = Number(row.amount) || 0;
    const paid = row.status === 'paid';
    const bucket = out.byPayer[row.payer];
    const currency = currencyForFeeType(row.fee_type);
    const cb = out.byCurrency[currency] || (out.byCurrency[currency] = { total: 0, paid: 0, outstanding: 0 });
    out.total += amount;
    if (paid) out.paid += amount; else out.outstanding += amount;
    if (bucket) { bucket.total += amount; if (paid) bucket.paid += amount; else bucket.outstanding += amount; }
    cb.total += amount; if (paid) cb.paid += amount; else cb.outstanding += amount;
    const pc = out.byPayerCurrency[row.payer]?.[currency];
    if (pc) { pc.total += amount; if (paid) pc.paid += amount; else pc.outstanding += amount; }
  }
  return out;
}

export const currencyForFeeType = feeType => CASE_FEE_CURRENCY[feeType] || 'PHP';
// 金額格式全站共用 hr-money.js（NT$6,000／₱20,000，不加空白）。
export { formatMoney };
export const formatFeeAmount = (amount, feeType) => formatMoney(amount, currencyForFeeType(feeType));

// 每月應收：只看仍有未收費用的案件。
export const filterMonthlyRowsUnpaid = rows => (rows || []).filter(row => (row.fees || []).some(fee => fee.status !== 'paid'));

// 每月應收 CSV：一筆費用一列，幣別分欄；加 BOM 讓 Excel 正確讀取中文。
const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
export function buildMonthlyFeeCsv(report, labels = CASE_FEE_LABELS.en) {
  const month = report?.month || '';
  const header = ['month', 'hired_on', 'case_number', 'worker', 'employer', 'job_type', 'fee_type', 'fee_label', 'payer', 'currency', 'amount', 'status', 'paid_on', 'note'];
  const lines = [header.map(csvCell).join(',')];
  for (const row of report?.rows || []) {
    const fees = row.fees?.length ? row.fees : [null];
    for (const fee of fees) {
      lines.push([
        month, row.hiredOn, row.caseNumber, row.workerName, row.employerName, row.jobType,
        fee?.feeType || '', fee ? (labels[fee.feeType] || fee.feeType) : '', fee?.payer || '', fee?.currency || '',
        fee ? fee.amount : '', fee?.status || '', fee?.paidOn || '', fee?.note || '',
      ].map(csvCell).join(','));
    }
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
export const isAdminPrincipal = principal => principal?.role === 'admin';

// ---- 每月錄用與應收費用報表（僅系統管理員）----
// 月份依「錄用日」＝案件建立日（錄用時才建立案件），以台灣時間（Asia/Taipei）計算。
// 認證費是新台幣（TWD），其他費用是菲律賓披索（PHP）：合計一律分幣別，不把不同幣別加在一起。
export const REPORT_CURRENCIES = ['PHP', 'TWD'];

export function normalizeFeeMonth(value) {
  const text = String(value ?? '').trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? text : null;
}

export function taipeiMonth(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit' }).formatToParts(date);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
}

const cents = value => Math.round((Number(value) || 0) * 100) / 100;
const roundBucket = bucket => ({ total: cents(bucket?.total), paid: cents(bucket?.paid), outstanding: cents(bucket?.outstanding) });
function byPayerCurrency(fees) {
  const summary = summarizeFees(fees).byPayerCurrency;
  return Object.fromEntries(['employer', 'worker'].map(payer => [
    payer, Object.fromEntries(REPORT_CURRENCIES.map(currency => [currency, roundBucket(summary[payer]?.[currency])])),
  ]));
}

// 月結畫面篩選後（例如只看未收）的合計：跟著可見列重算，統計卡與 CSV 才會與清單一致。
// rows 是 assembleMonthlyFeeReport 的列（fees 為 camelCase）。
export function summarizeMonthlyRows(rows = []) {
  const fees = (rows || []).flatMap(row => (row.fees || []).map(fee => ({
    fee_type: fee.feeType, payer: fee.payer, amount: fee.amount, status: fee.status,
  })));
  return { hired: (rows || []).length, byCurrency: byCurrency(fees), byPayerCurrency: byPayerCurrency(fees) };
}
function byCurrency(fees) {
  const summary = summarizeFees(fees).byCurrency;
  return Object.fromEntries(REPORT_CURRENCIES.map(currency => {
    const bucket = summary[currency] || { total: 0, paid: 0, outstanding: 0 };
    return [currency, { total: cents(bucket.total), paid: cents(bucket.paid), outstanding: cents(bucket.outstanding) }];
  }));
}

// cases：已錄用案件（hired_on 為 YYYY-MM-DD）；fees：這些案件的費用紀錄（作廢的不計入、不列出）。
// 回傳 { month, months, rows, summary }；沒指定月份時用最新有錄用的月份，都沒有就用本月。
export function assembleMonthlyFeeReport({ cases = [], fees = [], month = null, now = new Date() } = {}) {
  const feesByCase = new Map();
  for (const fee of fees) {
    if (fee?.voided_at) continue;
    const key = Number(fee.case_id);
    if (!feesByCase.has(key)) feesByCase.set(key, []);
    feesByCase.get(key).push(fee);
  }
  const byMonth = new Map();
  for (const item of cases) {
    const key = String(item.hired_on || '').slice(0, 7);
    if (!normalizeFeeMonth(key)) continue;
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(item);
  }
  const monthKeys = [...byMonth.keys()].sort().reverse();
  const months = monthKeys.map(key => ({
    month: key, hired: byMonth.get(key).length,
    byCurrency: byCurrency(byMonth.get(key).flatMap(item => feesByCase.get(Number(item.id)) || [])),
  }));
  const selected = month || monthKeys[0] || taipeiMonth(now);
  const rows = (byMonth.get(selected) || [])
    .slice()
    .sort((a, b) => String(a.hired_on).localeCompare(String(b.hired_on)) || Number(a.id) - Number(b.id))
    .map(item => {
      const list = (feesByCase.get(Number(item.id)) || []).slice().sort((a, b) => Number(a.id) - Number(b.id));
      return {
        caseId: Number(item.id), caseNumber: item.case_number || '', workerName: item.worker_name || '', employerName: item.employer_name || '',
        jobType: item.job_type || '', hiredOn: item.hired_on,
        fees: list.map(fee => ({ id: Number(fee.id), feeType: fee.fee_type, payer: fee.payer, currency: currencyForFeeType(fee.fee_type), amount: Number(fee.amount) || 0, status: fee.status, paidOn: fee.paid_on || null, note: fee.note || '' })),
        byCurrency: byCurrency(list),
      };
    });
  const monthFees = rows.flatMap(row => feesByCase.get(row.caseId) || []);
  return { month: selected, months, rows, summary: { hired: rows.length, byCurrency: byCurrency(monthFees), byPayerCurrency: byPayerCurrency(monthFees) } };
}


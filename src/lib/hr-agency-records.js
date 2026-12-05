import { addMonthsIso } from './hr-expiry-reminders.js';
import { migrateOnce } from './migrate-once.js';

// 台灣仲介的「法定留存紀錄」：依《私立就業服務機構許可及管理辦法》整理。
//   employer_contract  與雇主簽訂的書面契約（第 20 條）
//   worker_contract    與外國人簽訂的書面契約（第 21 條）
//   receipt            收費收據存根（第 4 條；介紹費要在聘僱契約生效後才能收）
//   absence_report     外國人連續曠職 3 日失去聯繫／行蹤不明（第 3、15、33 條）
//   recruitment_pack   招募許可申請文件（外國人聘僱許可及管理辦法）
// 文件資料依第 8 條要保存 5 年：資料庫不提供「刪除」，只能「作廢」（作廢後仍保留）；保存期限屆滿後才允許刪除。
// 不 import '@/…'，所以 node:test 可以直接測試；資料庫只需要有 query(sql, params)。

export const RECORD_KINDS = {
  employer_contract: { zh: '雇主服務契約（第 20 條）', en: 'Employer service contract (Art. 20)' },
  worker_contract: { zh: '外國人服務契約（第 21 條）', en: 'Worker service contract (Art. 21)' },
  receipt: { zh: '收費收據存根（第 4 條）', en: 'Fee receipt stub (Art. 4)' },
  absence_report: { zh: '曠職／行蹤不明通報', en: 'Absence / missing-worker report' },
  recruitment_pack: { zh: '招募許可文件', en: 'Recruitment permit documents' },
};
// 第 20 條第 2 項第 1 到 6 款（第 7 款是中央主管機關另外規定的事項）。
export const EMPLOYER_CONTRACT_CLAUSES = ['fees', 'payment_refund', 'no_show_damages', 'arrival_handover_health', 'repatriation_extension_management', 'breach_damages'];
// 第 21 條第 1 項：服務項目、費用項目及金額、收費及退費方式。
export const WORKER_CONTRACT_ITEMS = ['services', 'fees', 'payment_refund'];
// 招募許可應備文件（申請書另需專業人員簽名）。
export const RECRUITMENT_ITEMS = ['application', 'company_docs', 'job_certificate', 'domestic_roster', 'notice_proof', 'life_management_plan'];
export const RECEIPT_ITEMS = ['service_fee', 'intro_fee', 'registration_fee', 'other'];
export const ABSENCE_KINDS = ['absent_3_days', 'whereabouts_unknown'];
export const RETENTION_YEARS = 5;
export const RECORD_FILE_MAX_SIZE = 10 * 1024 * 1024;
export const RECORD_LIMIT_PER_AGENCY = 2000;

export const RECORD_ERRORS = {
  kind_invalid: '不支援的紀錄類型。',
  bad_date: '日期格式不正確。',
  date_required: '請填寫日期。',
  subject_required: '請選擇對應的雇主、工作者或需求單。',
  amount_invalid: '金額必須是 1 以上的整數。',
  receipt_no_required: '請填寫收據編號。',
  payer_invalid: '請選擇付款人。',
  item_invalid: '收費項目不正確。',
  intro_fee_before_contract: '介紹費必須在聘僱契約生效後才能收取：請填寫聘僱契約生效日，且收款日不得早於該日（第 4 條）。',
  absence_kind_invalid: '請選擇通報類型。',
  forbidden: '只有台灣仲介成員與系統管理者可以管理這些紀錄。',
  not_found: '找不到這筆紀錄。',
  fee_period_required: '向移工收服務費時，請填寫本次入國日、收費起始日與收費月數（1 到 12）。',
  fee_before_entry: '收費起始日不能早於本次入國日。',
  fee_prepaid: '服務費不得預先收取：收費期間的最後一個月必須已經開始（以收款日判斷）。',
  fee_over_cap: '超過服務費上限：第 1 年每月 1,800 元、第 2 年 1,700 元、第 3 年起 1,500 元。',
  retention: '依第 8 條，文件資料要保存 5 年，保存期限內不能刪除；如填錯請使用「作廢」。',
  already_voided: '這筆紀錄已經作廢。',
  reason_required: '請填寫作廢原因。',
  bad_format: '目前只接受 PDF、JPG 與 PNG 文件。',
  bad_size: '文件大小需介於 1 byte 到 10 MB。',
  limit: '紀錄數量已達上限。',
  no_key: '文件加密尚未設定，請聯絡系統管理者。',
  bad_body: '表單資料格式不正確。',
  agency_required: '請指定仲介機構。',
  ref_not_allowed: '選擇的雇主、工作者或需求單不屬於貴機構。',
};

const text = (value, max) => (typeof value === 'string' ? value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const idOrNull = value => (validId(value) ? Number(value) : null);
const bool = value => value === true || value === 'true' || value === 1;

// 日期：空白 → null；格式或不存在的日期 → undefined。
export function parseDate(value) {
  const raw = text(String(value ?? ''), 10);
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const date = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw ? undefined : raw;
}
const dayNumber = iso => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
export function addDays(iso, days) { return new Date((dayNumber(iso) + days) * 86400000).toISOString().slice(0, 10); }
export function diffDays(laterIso, earlierIso) { return dayNumber(laterIso) - dayNumber(earlierIso); }
export function addYears(iso, years) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}
const todayIso = (today = new Date()) => today.toISOString().slice(0, 10);

// 保存到哪一天：以「紀錄日期」與「建檔日」較晚者起算 5 年（較保守）。
export function retainUntil(recordDate, today = new Date()) {
  const base = recordDate > todayIso(today) ? recordDate : todayIso(today);
  return addYears(base, RETENTION_YEARS);
}

function flags(source, keys) { return Object.fromEntries(keys.map(key => [key, bool(source?.[key])])); }

// 向移工收的服務費上限（私立就業服務機構收費項目及金額標準第 6 條），依本次入國後的累計年度。
export function monthlyServiceFeeCap(entryOn, monthStartOn, returningSameEmployer = false) {
  if (returningSameEmployer) return 1500;
  return monthStartOn < addYears(entryOn, 1) ? 1800 : monthStartOn < addYears(entryOn, 2) ? 1700 : 1500;
}
export function checkWorkerServiceFee(data, amount, recordDate) {
  const entryOn = parseDate(data.entryOn);
  const serviceFrom = parseDate(data.serviceFrom);
  const months = Number(data.months || 1);
  if (entryOn === undefined || serviceFrom === undefined) return { error: 'bad_date' };
  if (!entryOn || !serviceFrom || !Number.isInteger(months) || months < 1 || months > 12) return { error: 'fee_period_required' };
  if (serviceFrom < entryOn) return { error: 'fee_before_entry' };
  const returningSameEmployer = bool(data.returningSameEmployer);
  const starts = Array.from({ length: months }, (_, index) => addMonthsIso(serviceFrom, index));
  if (starts[months - 1] > recordDate) return { error: 'fee_prepaid' };
  const cap = starts.reduce((sum, start) => sum + monthlyServiceFeeCap(entryOn, start, returningSameEmployer), 0);
  if (amount > cap) return { error: 'fee_over_cap' };
  return { data: { entryOn, serviceFrom, months, returningSameEmployer, cap } };
}

// 各類型專屬欄位。回傳 { error } 或 { data }。
function normalizeData(kind, input, recordDate) {
  const data = input && typeof input === 'object' ? input : {};
  if (kind === 'employer_contract') {
    return { data: { feeSummary: text(data.feeSummary, 1000), clauses: flags(data.clauses, EMPLOYER_CONTRACT_CLAUSES), homeCare: bool(data.homeCare), personallySigned: bool(data.personallySigned) } };
  }
  if (kind === 'worker_contract') {
    return { data: { items: flags(data.items, WORKER_CONTRACT_ITEMS), feeSummary: text(data.feeSummary, 1000), homeCare: bool(data.homeCare), personallySigned: bool(data.personallySigned),
      translationProvided: bool(data.translationProvided), translationLanguage: text(data.translationLanguage, 40) } };
  }
  if (kind === 'receipt') {
    const payer = text(data.payer, 12);
    if (payer !== 'employer' && payer !== 'worker') return { error: 'payer_invalid' };
    const item = text(data.item, 20) || 'service_fee';
    if (!RECEIPT_ITEMS.includes(item)) return { error: 'item_invalid' };
    const rawAmount = typeof data.amount === 'number' ? String(data.amount) : text(String(data.amount ?? ''), 15).replace(/,/g, '');
    if (!/^\d{1,10}$/.test(rawAmount) || Number(rawAmount) < 1) return { error: 'amount_invalid' };
    const receiptNo = text(data.receiptNo, 60);
    if (!receiptNo) return { error: 'receipt_no_required' };
    const contractEffectiveOn = parseDate(data.contractEffectiveOn);
    if (contractEffectiveOn === undefined) return { error: 'bad_date' };
    if (item === 'intro_fee' && (!contractEffectiveOn || recordDate < contractEffectiveOn)) return { error: 'intro_fee_before_contract' };
    let fee = {};
    if (payer === 'worker' && item === 'service_fee') {
      const checked = checkWorkerServiceFee(data, Number(rawAmount), recordDate);
      if (checked.error) return checked;
      fee = checked.data;
    }
    return { data: { payer, item, amount: Number(rawAmount), receiptNo, contractEffectiveOn, refundWindowEndsOn: contractEffectiveOn ? addDays(contractEffectiveOn, 40) : null, ...fee } };
  }
  if (kind === 'absence_report') {
    const reportKind = text(data.reportKind, 30);
    if (!ABSENCE_KINDS.includes(reportKind)) return { error: 'absence_kind_invalid' };
    const entryOn = parseDate(data.entryOn);
    const reportedOn = parseDate(data.reportedOn);
    const lastContactOn = parseDate(data.lastContactOn);
    if (entryOn === undefined || reportedOn === undefined || lastContactOn === undefined) return { error: 'bad_date' };
    if (entryOn && recordDate < entryOn) return { error: 'bad_date' };
    if (reportedOn && reportedOn < recordDate) return { error: 'bad_date' };
    return { data: { reportKind, entryOn, reportedOn, lastContactOn, reportNo: text(data.reportNo, 60), entryWindow: entryWindow(entryOn, recordDate) } };
  }
  if (kind === 'recruitment_pack') {
    const adStartOn = parseDate(data.adStartOn);
    const adEndOn = parseDate(data.adEndOn);
    const certificateIssuedOn = parseDate(data.certificateIssuedOn);
    if (adStartOn === undefined || adEndOn === undefined || certificateIssuedOn === undefined) return { error: 'bad_date' };
    if (adStartOn && adEndOn && adEndOn < adStartOn) return { error: 'bad_date' };
    return { data: { adStartOn, adEndOn, certificateIssuedOn, professionalName: text(data.professionalName, 80), items: flags(data.items, RECRUITMENT_ITEMS),
      // 刊登求才廣告期滿之日起滿 14 日為招募期間（外國人聘僱許可及管理辦法；本欄位是估算，請以官方規定為準）。
      recruitmentEndsOn: adEndOn ? addDays(adEndOn, 14) : null } };
  }
  return { error: 'kind_invalid' };
}

// 入國後第幾日發生（入國當日算第 1 日）：第 15 條把入國第 31 到 90 日、以及 30 日內因機構未善盡受任事務者，列入行蹤不明比率查核。
export function entryWindow(entryOn, eventOn) {
  if (!entryOn || !eventOn) return null;
  const day = diffDays(eventOn, entryOn) + 1;
  return { day, window: day <= 30 ? 'within_30' : day <= 90 ? 'day_31_90' : 'after_90' };
}

// 回傳 { error: code } 或 { value: { kind, recordDate, employerId, workerId, caseId, jobOrderId, note, data } }。
export function normalizeRecordInput(input = {}) {
  const kind = text(input.kind, 30);
  if (!RECORD_KINDS[kind]) return { error: 'kind_invalid' };
  const recordDate = parseDate(input.recordDate);
  if (recordDate === undefined) return { error: 'bad_date' };
  if (!recordDate) return { error: 'date_required' };
  const refs = { employerId: idOrNull(input.employerId), workerId: idOrNull(input.workerId), caseId: idOrNull(input.caseId), jobOrderId: idOrNull(input.jobOrderId) };
  const parsed = normalizeData(kind, input.data, recordDate);
  if (parsed.error) return { error: parsed.error };
  // 每種類型至少要有的對象。
  if (kind === 'employer_contract' && !refs.employerId) return { error: 'subject_required' };
  if ((kind === 'worker_contract' || kind === 'absence_report') && !refs.workerId) return { error: 'subject_required' };
  if (kind === 'recruitment_pack' && !refs.jobOrderId) return { error: 'subject_required' };
  if (kind === 'receipt' && (parsed.data.payer === 'employer' ? !refs.employerId : !refs.workerId)) return { error: 'subject_required' };
  return { value: { kind, recordDate, ...refs, note: text(input.note, 500), data: parsed.data } };
}

// 這筆紀錄目前還缺什麼／要注意什麼。回傳 [{ code, n? }]，畫面依語言顯示。已作廢的紀錄不提醒。
export function recordWarnings(record, today = new Date()) {
  if (!record || record.voided_at) return [];
  const data = record.data || {};
  const out = [];
  const count = (map, keys) => keys.filter(key => !map?.[key]).length;
  if (record.kind === 'employer_contract') {
    const missing = count(data.clauses, EMPLOYER_CONTRACT_CLAUSES);
    if (missing) out.push({ code: 'clauses_missing', n: missing });
    if (data.homeCare && !data.personallySigned) out.push({ code: 'not_personally_signed' });
  } else if (record.kind === 'worker_contract') {
    const missing = count(data.items, WORKER_CONTRACT_ITEMS);
    if (missing) out.push({ code: 'items_missing', n: missing });
    if (data.homeCare && !data.personallySigned) out.push({ code: 'not_personally_signed' });
    if (!data.translationProvided) out.push({ code: 'no_translation' });
  } else if (record.kind === 'absence_report') {
    const recordDate = String(record.record_date || '').slice(0, 10);
    if (!data.reportedOn && recordDate && diffDays(todayIso(today), recordDate) >= 3) out.push({ code: 'absence_unreported' });
  } else if (record.kind === 'recruitment_pack') {
    const missing = count(data.items, RECRUITMENT_ITEMS);
    if (missing) out.push({ code: 'items_missing', n: missing });
    if (!data.professionalName) out.push({ code: 'no_professional' });
  }
  return out;
}

// 近 24 個月的行蹤不明件數（依入國後第幾日分類），給畫面摘要用。附表一的人數與比率門檻系統未內建。
export function absenceSummary(records, today = new Date()) {
  const since = addYears(todayIso(today), -2);
  const summary = { within_30: 0, day_31_90: 0, after_90: 0, unknown: 0, total: 0 };
  for (const record of records || []) {
    if (record.kind !== 'absence_report' || record.voided_at || record.data?.reportKind !== 'whereabouts_unknown') continue;
    if (String(record.record_date || '').slice(0, 10) < since) continue;
    summary.total += 1;
    summary[record.data.entryWindow?.window || 'unknown'] += 1;
  }
  return summary;
}

// ---- 權限 ----
export function canViewAgencyRecords(principal, agencyId) {
  if (!principal || !validId(agencyId)) return false;
  if (principal.role === 'admin') return true;
  return principal.role === 'agency' && principal.agency_type === 'taiwan' && Number(principal.agency_id) === Number(agencyId);
}
// 新增：台灣仲介任何成員；作廢與刪除：仲介管理者與系統管理者。
export const canCreateAgencyRecords = canViewAgencyRecords;
export function canManageAgencyRecords(principal, agencyId) {
  return canViewAgencyRecords(principal, agencyId) && (principal.role === 'admin' || !!principal.is_agency_admin);
}
export function resolveRecordsAgencyId(principal, requested) {
  if (principal?.role === 'admin') return validId(requested) ? Number(requested) : null;
  if (principal?.role === 'agency' && validId(principal.agency_id)) return Number(principal.agency_id);
  return null;
}
export function canDeleteRecord(record, today = new Date()) {
  return !!record?.retain_until && String(record.retain_until).slice(0, 10) <= todayIso(today);
}

// ---- 資料表 ----
export function ensureAgencyRecordsSchema(db) { return migrateOnce('agency-records', () => migrateAgencyRecordsSchema(db)); }
async function migrateAgencyRecordsSchema(db) {
  // employer / worker / case / order 用 ON DELETE SET NULL，並另存名稱快照：刪除這些資料不會連帶刪掉依法要保存的紀錄。
  await db.query(`CREATE TABLE IF NOT EXISTS hr_agency_records (
    id BIGSERIAL PRIMARY KEY,
    agency_id BIGINT NOT NULL REFERENCES hr_agencies(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    record_date DATE NOT NULL,
    employer_id BIGINT REFERENCES hr_employers(id) ON DELETE SET NULL,
    worker_id BIGINT REFERENCES hr_workers(id) ON DELETE SET NULL,
    case_id BIGINT REFERENCES hr_cases(id) ON DELETE SET NULL,
    job_order_id BIGINT REFERENCES hr_job_orders(id) ON DELETE SET NULL,
    subject_label TEXT NOT NULL DEFAULT '',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    note TEXT NOT NULL DEFAULT '',
    original_filename TEXT,
    content_type TEXT,
    size_bytes INTEGER,
    sha256 TEXT,
    iv BYTEA,
    auth_tag BYTEA,
    encrypted_data BYTEA,
    retain_until DATE NOT NULL,
    voided_at TIMESTAMPTZ,
    voided_by TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_agency_records_agency ON hr_agency_records(agency_id, kind, record_date DESC, id DESC)');
}

export const RECORD_LIST_COLUMNS = `id,agency_id,kind,to_char(record_date,'YYYY-MM-DD') AS record_date,employer_id,worker_id,case_id,job_order_id,subject_label,data,note,
  original_filename,content_type,size_bytes,(encrypted_data IS NOT NULL) AS has_file,to_char(retain_until,'YYYY-MM-DD') AS retain_until,voided_at,voided_by,void_reason,created_by,created_at`;

export async function listAgencyRecords(db, agencyId, kind = '') {
  const params = [agencyId];
  let where = 'agency_id=$1';
  if (kind) { params.push(kind); where += ` AND kind=$${params.length}`; }
  const result = await db.query(`SELECT ${RECORD_LIST_COLUMNS} FROM hr_agency_records WHERE ${where} ORDER BY record_date DESC, id DESC LIMIT 500`, params);
  return result.rows || [];
}

// 確認雇主、工作者、需求單都屬於這個台灣仲介，回傳名稱快照；不屬於就回傳 { error: 'ref_not_allowed' }。
// 工作者是否屬於這個台灣仲介，看他有沒有案件掛在這個仲介的雇主底下。
export async function resolveRecordSubjects(db, agencyId, refs) {
  const labels = [];
  const first = async (sql, params) => (await db.query(sql, params)).rows?.[0];
  if (refs.employerId) {
    const row = await first('SELECT name FROM hr_employers WHERE id=$1 AND agency_id=$2', [refs.employerId, agencyId]);
    if (!row) return { error: 'ref_not_allowed' };
    labels.push(row.name);
  }
  if (refs.workerId) {
    const row = await first(`SELECT w.name FROM hr_workers w WHERE w.id=$1 AND EXISTS (
      SELECT 1 FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.worker_id=w.id AND e.agency_id=$2)`, [refs.workerId, agencyId]);
    if (!row) return { error: 'ref_not_allowed' };
    labels.push(row.name);
  }
  if (refs.caseId) {
    const row = await first('SELECT c.case_number FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1 AND e.agency_id=$2', [refs.caseId, agencyId]);
    if (!row) return { error: 'ref_not_allowed' };
    labels.push(row.case_number);
  }
  if (refs.jobOrderId) {
    const row = await first('SELECT o.id, e.name FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 AND e.agency_id=$2', [refs.jobOrderId, agencyId]);
    if (!row) return { error: 'ref_not_allowed' };
    labels.unshift(`${row.name}（需求 #${row.id}）`);
  }
  return { label: labels.join(' · ').slice(0, 300) };
}

// ---- 評鑑自評：缺契約、缺收據、紀錄不完整 ----
// 只看傳進來的雇主、案件與紀錄；已作廢的紀錄不算。
export function selfCheck({ employers = [], cases = [], records = [] } = {}) {
  const live = records.filter(record => !record.voided_at);
  const has = (kind, key, id) => live.some(record => record.kind === kind && Number(record[key]) === Number(id));
  const workers = new Map();
  for (const item of cases) if (item.worker_id) workers.set(Number(item.worker_id), item.worker_name || `#${item.worker_id}`);
  const withCases = new Set(cases.map(item => Number(item.employer_id)));
  const employerNames = employers.filter(item => withCases.has(Number(item.id)));
  return {
    employersWithoutContract: employerNames.filter(item => !has('employer_contract', 'employer_id', item.id)).map(item => item.name),
    workersWithoutContract: [...workers].filter(([id]) => !has('worker_contract', 'worker_id', id)).map(([, name]) => name),
    workersWithoutReceipt: [...workers].filter(([id]) => !has('receipt', 'worker_id', id)).map(([, name]) => name),
    incompleteRecords: live.filter(record => recordWarnings(record).length).map(record => `${record.subject_label || '#' + record.id}（${record.record_date}）`),
  };
}

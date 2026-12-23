// 個人文件 OCR 預檢規則。純函式：輸入 OCR 文字與工作者資料，輸出「提示」清單。
// 只提示、不自動核准或退回；最後由審核人員決定。
//
// 每個提示：{ code, level, data }
//   level：'pass'（看起來沒問題）、'warn'（審核時請特別注意）、'info'（無法判斷，請人工確認）
//
// 規則依既有文件校準（2026-12，212 份）：
// - 護照：MRZ 檢查碼都對才信任讀出的到期日／生日；到期或不滿 6 個月提醒。
// - NBI：只取「VALID UNTIL」後幾行內的日期，取最晚的一個（同一行常並列出生日期）。
// - 國民身分證：退件原因「need to capture the biometrics side」= 只交了背面；背面有 KASARIAN／BLOOD TYPE 等字、沒有姓名欄。
// - PSA 系列：出生、結婚、CENOMAR 三大類用表頭區分；出生證明與 LCR 1A 版面重疊，不互相判錯。
//
// 各階段的專屬規則（2026-12 依既有 43 份 A／D 階段文件校準；合約、簽證、OEC 當時還沒有任何上傳，規則依文件格式推定）：
// - A 簽約前
//   · PEOS：讀「COMPLETION DATE」，顯示完成日（DMW 未公告證書效期，不做到期判斷）。
//   · E-registration／DMW Info Sheet（同一份 Worker's Information Sheet）：生日與履歷比對；
//     表上登記的護照已過期 → 提醒更新 DMW 線上資料；號碼與新護照不同由背景工作比對（見 hr-document-precheck-store.js）。
// - C 契約與簽證
//   · 合約：表頭指紋（EMPLOYMENT CONTRACT／勞動契約）與姓名。
//   · 簽證：優先讀簽證 MRZ（V 開頭，檢查碼正確才信任）的效期，其次讀「ENTRY BEFORE／VALID UNTIL」；
//     已過期或 30 天內到期提醒；簽證上的護照號碼與新護照不同由背景工作比對。
// - D 出境前
//   · OEC：讀「VALID UNTIL」；只有簽發日時依「簽發後 60 天有效」推估（標示為推估）；已過期或 14 天內到期提醒。
//   · SSS：表頭指紋與姓名（照片倒置時 OCR 會另外試其他方向，見 hr-document-ocr.js）。
import { findMrz } from './hr-document-mrz.js';
import { splitPersonName } from './person-name.js';

export const PRECHECK_VERSION = 2;
export const MIN_TEXT_CHARS = 80;
export const PASSPORT_MIN_MONTHS = 6;
export const NBI_WARN_DAYS = 90;
export const VISA_WARN_DAYS = 30;
export const OEC_WARN_DAYS = 14;
export const OEC_VALID_DAYS = 60; // OEC 自簽發日起 60 天內有效（單次出境）
const INFO_SHEET_TYPES = new Set(['e_registration', 'dmw_info_sheet']);

const PASSPORT_TYPES = new Set(['passport_new', 'passport_old']);
// 不期待有文字的類型（大頭照）：不做可讀性與種類判斷
const NO_TEXT_TYPES = new Set(['photos']);

// 各類文件的表頭指紋。group 相同的類型彼此不判錯（版面相同或常被混用）。
const FINGERPRINTS = [
  // 「PASSPORT」常出現在其他表格的欄位名稱（e-Registration 的護照號碼欄），判斷交錯文件時只認 MRZ 開頭或 PASAPORTE
  { group: 'passport', types: ['passport_new', 'passport_old'], re: /PASAPORTE|PASSPORT|P<PHL/i, strong: /PASAPORTE|P<PHL/i },
  { group: 'nbi', types: ['nbi_clearance'], re: /\bNBI\b|BUREAU\s+OF\s+INVESTIGATION/i },
  { group: 'national_id', types: ['national_id'], re: /APELYIDO|GITNANG|KAPANGANAKAN|PAMBANSANG|PAGKAKAKILANLAN|PHILSYS|KASARIAN/i },
  { group: 'peos', types: ['peos'], re: /\bPEOS\b|PRE-?\s*EMPLOYMENT\s+ORIENTATION/i },
  { group: 'worker_sheet', types: ['e_registration', 'dmw_info_sheet'], re: /INFORMA\s?TION\s+SHEET|E-?\s*REGISTRATION|WORKER\s+INFORMA\s?TION/i },
  { group: 'birth', types: ['psa_birth', 'psa_child_birth', 'lcr_form_1a'], re: /LIVE\s*BIRTH|FACTS\s+OF\s+BIRTH|REGISTRY\s+BOOK\s+OF\s+BIRTH/i },
  { group: 'marriage', types: ['psa_marriage'], re: /CERTIFICATE\s+OF\s+MARRIAGE/i },
  { group: 'cenomar', types: ['psa_cenomar'], re: /NO\s+MARRIAGE|INDICES\s+OF\s+MARRIAGES?|ADVISORY\s+ON\s+MARRIAGES?|NOT\s+BEEN\s+ENROLLED|CENOMAR/i },
  { group: 'voter', types: ['voter_id'], re: /COMMISSION\s+ON\s+ELECTIONS|COMELEC|VOTER/i, strong: /COMMISSION\s+ON\s+ELECTIONS|COMELEC/i },
  { group: 'tesda', types: ['tesda_nc2'], re: /\bTESDA\b|TECHNICAL\s+EDUCATION|NATIONAL\s+CERTIFICATE|CERTIFICATE\s+OF\s+COMPETENCY/i, strong: /TECHNICAL\s+EDUCATION|NATIONAL\s+CERTIFICATE|CERTIFICATE\s+OF\s+COMPETENCY/i },
  { group: 'tin', types: ['tin_id'], re: /INTERNAL\s+REVENUE|\bBIR\b|TAXPAYER/i, strong: /INTERNAL\s+REVENUE|TAXPAYER/i },
  { group: 'boi', types: ['boi_travel_record'], re: /BUREAU\s+OF\s+IMMIGRATION|TRAVEL\s+RECORDS?|IMMIGRATION/i },
  { group: 'sss', types: ['sss_contribution'], re: /SOCIAL\s+SECURITY|\bSSS\b|CONTRIBUTIONS?/i },
  { group: 'medical', types: ['medical'], re: /MEDICAL|LABORATORY|PHYSICAL\s+EXAMINATION/i },
  // 合約常提到簽證、護照、OEC 等字，判斷交錯時只認表頭
  { group: 'contract', types: ['contract'], re: /EMPLOYMENT\s+CONTRACT|CONTRACT\s+OF\s+EMPLOYMENT|LABOU?R\s+CONTRACT|勞動契約|勞動\s*契約|聘僱契約|僱傭契約|MANILA\s+ECONOMIC|\bMECO\b/i,
    strong: /EMPLOYMENT\s+CONTRACT|CONTRACT\s+OF\s+EMPLOYMENT|勞動契約|聘僱契約/i },
  { group: 'visa', types: ['visa'], re: /\bVISA\b|簽證|V<TWN|ENTRY\s+BEFORE|入境限期/i, strong: /簽證|V<TWN|ENTRY\s+BEFORE|入境限期/i },
  { group: 'oec', types: ['oec'], re: /OVERSEAS\s+EMPLOYMENT\s+CERTIFICATE|\bOEC\b|OFW\s+PASS|BALIK[\s-]+MANGGAGAWA/i,
    strong: /OVERSEAS\s+EMPLOYMENT\s+CERTIFICATE|OFW\s+PASS/i },
];
// 只在「讀不到本類指紋」時，才拿來判斷是不是交錯文件的強指紋（避免一般字眼誤判）。
// fp.strong：判斷交錯時改用的較嚴格條件（e-Registration 等表格本身就有 PASSPORT、BIR、TESDA、VOTER 欄位）
const STRONG_GROUPS = new Set(['passport', 'nbi', 'national_id', 'peos', 'birth', 'marriage', 'cenomar', 'voter', 'tesda', 'tin', 'contract', 'visa', 'oec']);

export const textChars = text => String(text || '').replace(/[^A-Za-z0-9]/g, '').length;
// OCR 常把名字裡的 O/I/S 讀成 0/1/5，比對前換回字母
const tokens = text => String(text || '').toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z]+/).filter(Boolean);

function editDistanceAtMost1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// 名字的字（3 個字母以上）是否出現在文件文字裡；5 個字母以上允許錯 1 個字（OCR 誤讀）
function tokenFound(token, haystack, haystackSet) {
  if (haystackSet.has(token)) return true;
  if (token.length < 5) return false;
  return haystack.some(word => editDistanceAtMost1(token, word));
}

// 回傳 null 表示名字不是拉丁字母、無法比對
export function matchName(workerName, text) {
  const { surname, givenName, middleName } = splitPersonName(workerName);
  const surnameTokens = tokens(surname).filter(t => t.length >= 2);
  const givenTokens = tokens(givenName).filter(t => t.length >= 3);
  const middleTokens = tokens(middleName).filter(t => t.length >= 3);
  if (!surnameTokens.length && !givenTokens.length) return null;
  const haystack = tokens(text);
  const set = new Set(haystack);
  const surnameFound = surnameTokens.length ? surnameTokens.every(t => tokenFound(t, haystack, set)) : null;
  const givenFound = givenTokens.filter(t => tokenFound(t, haystack, set)).length;
  const middleFound = middleTokens.filter(t => tokenFound(t, haystack, set)).length;
  return { surnameFound, givenFound, givenTotal: givenTokens.length, middleFound, middleTotal: middleTokens.length };
}

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12 };
const iso = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

// 找出文字裡的日期：月份英文 DD, YYYY；DD 月份英文 YYYY；MM/DD/YYYY、MM-DD-YYYY（菲律賓文件慣用月在前）；
// YYYY-MM-DD、YYYY/MM/DD（DMW 線上資料表、台灣簽證）。OCR 常把 October 的 O 讀成 Q。
const MONTH_RE = '(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|[OQ]CT|NOV|DEC)';
const monthNumber = name => MONTHS[name.toUpperCase().replace(/^Q/, 'O')];
export function findDates(text) {
  const out = [];
  const source = String(text || '');
  const push = (date, index) => { if (date && !out.some(d => d.index === index)) out.push({ date, index }); };
  for (const m of source.matchAll(new RegExp(`\\b${MONTH_RE}[A-Z]*\\.?\\s*(\\d{1,2})\\s*,?\\s*((?:19|20)\\d{2})\\b`, 'gi'))) push(iso(Number(m[3]), monthNumber(m[1]), Number(m[2])), m.index);
  for (const m of source.matchAll(new RegExp(`\\b(\\d{1,2})[\\s-]*${MONTH_RE}[A-Z]*\\.?[\\s-]*((?:19|20)\\d{2})\\b`, 'gi'))) push(iso(Number(m[3]), monthNumber(m[2]), Number(m[1])), m.index);
  for (const m of source.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2})\b/g)) push(iso(Number(m[3]), Number(m[1]), Number(m[2])), m.index);
  for (const m of source.matchAll(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) push(iso(Number(m[1]), Number(m[2]), Number(m[3])), m.index);
  return out.sort((a, b) => a.index - b.index);
}

// 標籤所在行與後 after 行內的日期；pick：'latest'（效期，取最晚）｜'first'
function datesNear(text, label, { after = 3, pick = 'latest' } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  let best = null;
  for (let index = 0; index < lines.length; index += 1) {
    if (!label.test(lines[index])) continue;
    const found = findDates(lines.slice(index, index + after + 1).join('\n'));
    if (pick === 'first' && found.length) return found[0].date;
    for (const { date } of found) if (!best || date > best) best = date;
  }
  return best;
}

// NBI：「VALID UNTIL」所在行與後 3 行內的日期，取最晚的
export const findNbiValidUntil = text => datesNear(text, /UNTIL|VALID\s*UN/i);

// PEOS：「COMPLETION DATE」後面的日期
export const findPeosCompletionDate = text => datesNear(text, /COMPLETION\s*DATE/i, { after: 1, pick: 'first' });

// Worker's Information Sheet：「Date of Birth」（OCR 常把 Birth 拆到下一行）
export const findSheetBirthDate = text => datesNear(text, /DATE\s*OF\s*(?:B\s*I\s*R\s*T\s*H|(?=\d)|$)/i, { after: 1, pick: 'first' });

// Worker's Information Sheet 的證件表：PASSPORT 號碼 到期日（OCR 常讀成「P ASSPORT」）
export function findSheetPassport(text) {
  const m = String(text || '').match(/P\s?ASSPORT\s+([A-Z]{1,2}\d{6,8}[A-Z]?)\s+((?:19|20)\d{2})-(\d{2})-(\d{2})/i);
  if (!m) return null;
  return { number: m[1].toUpperCase(), expiryDate: iso(Number(m[2]), Number(m[3]), Number(m[4])) };
}

// 菲律賓護照號碼（P + 7 位數 + 字母；舊式為兩個字母 + 7 位數）
export function findPhilippinePassportNumber(text) {
  const m = String(text || '').toUpperCase().match(/\b(P\d{7}[A-Z]|[A-Z]{2}\d{7})\b/);
  return m ? m[1] : null;
}

// 簽證：「ENTRY BEFORE／VALID UNTIL／入境限期／有效期限」附近的日期，取最晚的
export const findVisaValidUntil = text => datesNear(text, /ENTRY\s*BEFORE|VALID\s*(UNTIL|THRU|TILL)|入境限期|有效期限|EXPIR/i, { after: 2 });

// OEC：有「VALID UNTIL」就用；沒有就用簽發日推估（+60 天）
export function findOecValidity(text) {
  const until = datesNear(text, /VALID\s*(UNTIL|THRU|TILL)|VALIDITY|EXPIR/i, { after: 2 });
  if (until) return { validUntil: until, estimated: false };
  const issued = datesNear(text, /DATE\s*(OF\s*)?ISSU|ISSUED|ISSUANCE/i, { after: 1, pick: 'first' });
  return issued ? { validUntil: addDays(issued, OEC_VALID_DAYS), issuedOn: issued, estimated: true } : null;
}

const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
function addDays(isoDate, days) {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
const addMonths = (isoDate, months) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, d));
  return date.toISOString().slice(0, 10);
};
export const maskDocumentNumber = value => (value ? `${'•'.repeat(Math.max(0, value.length - 3))}${value.slice(-3)}` : null);

function detectGroups(text) {
  return FINGERPRINTS.filter(fp => fp.re.test(text));
}

// 文字裡有沒有這類文件自己的表頭：true／false；這類文件沒有指紋時回傳 null（給 OCR 判斷要不要試其他方向）
export function matchesOwnType(typeKey, text) {
  const own = FINGERPRINTS.find(fp => fp.types.includes(typeKey));
  return own ? own.re.test(String(text || '')) : null;
}

// 效期判斷：已過期 → expired；warnDays 天內 → expiring；其餘 → valid
function validityStatus(today, validUntil, warnDays) {
  const days = daysBetween(today, validUntil);
  return { days, status: days < 0 ? 'expired' : days < warnDays ? 'expiring' : 'valid' };
}

// ocr：hr-document-ocr.js 的 ocrDocument 結果
// worker：{ name, birthDate }（birthDate 為 YYYY-MM-DD 或空）
// duplicates：同一個檔案（sha256 相同）先前的上傳 [{ typeKey, sameWorker, sameRequirement, decision }]
// today：YYYY-MM-DD
export function precheckDocument({ typeKey, ocr, worker = {}, duplicates = [], today = new Date().toISOString().slice(0, 10) }) {
  const findings = [];
  const extracted = {};
  const add = (code, level, data) => findings.push(data ? { code, level, data } : { code, level });

  // 同一個檔案先前上傳過：只出一筆提示。同一項目重傳（例如補備註）不算問題，除非那一版被退回過。
  // 優先指出最值得注意的那一筆：被退回過 > 別的工作者 > 同一工作者的其他項目
  const relevant = duplicates.filter(dup => !dup.sameRequirement || dup.decision === 'returned');
  if (relevant.length) {
    const rank = dup => (dup.sameRequirement ? 0 : !dup.sameWorker ? 1 : 2);
    const first = [...relevant].sort((a, b) => rank(a) - rank(b))[0];
    // 別的工作者也交過同一個檔案、或重交被退回的同一檔案 → warn；同一工作者放在不同項目 → info
    add('duplicate_file', first.sameWorker && !first.sameRequirement ? 'info' : 'warn', {
      count: relevant.length, typeKey: first.typeKey, sameWorker: !!first.sameWorker, sameRequirement: !!first.sameRequirement, decision: first.decision || null,
    });
  }

  if (!ocr?.ok) {
    add('ocr_failed', 'info', { reason: ocr?.code || 'ocr_failed' });
    return { version: PRECHECK_VERSION, findings, extracted };
  }
  if (NO_TEXT_TYPES.has(typeKey)) return { version: PRECHECK_VERSION, findings, extracted };

  const text = String(ocr.text || '');
  const isPassport = PASSPORT_TYPES.has(typeKey);
  const isVisa = typeKey === 'visa';
  // 護照讀 P 開頭的 MRZ；簽證只認 V 開頭的（掃描常連護照資料頁一起）
  const mrzOptions = isVisa ? { kind: 'V' } : {};
  const mrz = isPassport || isVisa
    ? [findMrz(text, mrzOptions), findMrz(ocr.mrzText, mrzOptions)].filter(Boolean).sort((a, b) => Number(b.valid) - Number(a.valid))[0] || null
    : null;
  const readable = textChars(text) >= MIN_TEXT_CHARS || !!mrz?.valid;
  // 讀不出字不代表文件有問題（手機翻拍、反光），只請人工確認
  if (!readable) add('unreadable', 'info', { chars: textChars(text) });

  // 文件種類
  const detected = detectGroups(`${text}\n${ocr.mrzText || ''}`);
  const own = FINGERPRINTS.find(fp => fp.types.includes(typeKey));
  if (own && readable) {
    if (detected.some(fp => fp.group === own.group) || ((isPassport || isVisa) && mrz)) add('type_match', 'pass');
    else {
      const all = `${text}
${ocr.mrzText || ''}`;
      const other = detected.find(fp => STRONG_GROUPS.has(fp.group) && fp.group !== own.group && (!fp.strong || fp.strong.test(all)));
      if (other) add('type_mismatch', 'warn', { detected: other.types[0] });
      else add('type_unconfirmed', 'info');
    }
  }

  // 文件上的生日與履歷比對（source：passport｜visa｜sheet，決定提示文字怎麼稱呼這份文件）
  function compareBirthDate(documentDate, source) {
    if (!documentDate || !worker.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(worker.birthDate)) return;
    extracted.birthDate = documentDate;
    const same = documentDate === worker.birthDate;
    add(same ? 'birth_date_match' : 'birth_date_mismatch', same ? 'pass' : 'warn', { documentDate, profileDate: worker.birthDate, source });
  }

  // 護照 MRZ
  if (isPassport) {
    if (!mrz) add('mrz_not_found', 'info');
    else if (!mrz.expiryDateValid) add('mrz_unverified', 'info');
    if (mrz?.expiryDateValid) {
      extracted.expiryDate = mrz.expiryDate;
      extracted.expirySource = 'mrz';
      if (mrz.documentNumberValid) extracted.documentNumberMasked = maskDocumentNumber(mrz.documentNumber);
      if (mrz.expiryDate < today) add('passport_expired', 'warn', { expiryDate: mrz.expiryDate });
      else if (mrz.expiryDate < addMonths(today, PASSPORT_MIN_MONTHS)) add('passport_expiring', 'warn', { expiryDate: mrz.expiryDate, months: PASSPORT_MIN_MONTHS });
      else add('passport_valid', 'pass', { expiryDate: mrz.expiryDate });
    }
    if (mrz?.birthDateValid) compareBirthDate(mrz.birthDate, 'passport');
  }

  // NBI 效期
  if (typeKey === 'nbi_clearance' && readable) {
    const validUntil = findNbiValidUntil(text);
    if (!validUntil) add('nbi_date_not_found', 'info');
    else {
      extracted.expiryDate = validUntil;
      extracted.expirySource = 'nbi';
      const days = daysBetween(today, validUntil);
      if (days < 0) add('nbi_expired', 'warn', { validUntil });
      else if (days < NBI_WARN_DAYS) add('nbi_expiring', 'warn', { validUntil, days });
      else add('nbi_valid', 'pass', { validUntil });
    }
  }

  // A：PEOS 完成日（未來的日期多半是 OCR 讀錯，略過）
  if (typeKey === 'peos' && readable) {
    const completedOn = findPeosCompletionDate(text);
    if (completedOn && completedOn <= today) { extracted.completedOn = completedOn; add('peos_completed', 'pass', { date: completedOn }); }
    else add('peos_date_not_found', 'info');
  }

  // A：Worker's Information Sheet（E-registration／DMW Info Sheet）
  if (INFO_SHEET_TYPES.has(typeKey) && readable) {
    const birth = findSheetBirthDate(text);
    if (birth && birth <= today) compareBirthDate(birth, 'sheet');
    const passport = findSheetPassport(text);
    if (passport?.expiryDate) {
      extracted.passportExpiry = passport.expiryDate;
      extracted.passportNumberMasked = maskDocumentNumber(passport.number);
      if (passport.expiryDate < today) add('sheet_passport_expired', 'warn', { expiryDate: passport.expiryDate });
    }
  }

  // C：簽證效期（MRZ 檢查碼正確優先，其次是「ENTRY BEFORE／VALID UNTIL」）
  if (isVisa && readable) {
    const fromMrz = mrz?.expiryDateValid ? mrz.expiryDate : null;
    const validUntil = fromMrz || findVisaValidUntil(text);
    if (!validUntil) add('visa_date_not_found', 'info');
    else {
      extracted.expiryDate = validUntil;
      extracted.expirySource = fromMrz ? 'visa_mrz' : 'visa_text';
      const { days, status } = validityStatus(today, validUntil, VISA_WARN_DAYS);
      if (status === 'expired') add('visa_expired', 'warn', { validUntil });
      else if (status === 'expiring') add('visa_expiring', 'warn', { validUntil, days });
      else add('visa_valid', 'pass', { validUntil });
    }
    if (mrz?.birthDateValid) compareBirthDate(mrz.birthDate, 'visa');
    // 簽證上的護照號碼（印在欄位上或 MRZ 號碼欄）；和新護照比對交給背景工作
    const passportNumber = findPhilippinePassportNumber(text) || (mrz?.documentNumberValid ? findPhilippinePassportNumber(mrz.documentNumber) : null);
    if (passportNumber) extracted.passportNumberMasked = maskDocumentNumber(passportNumber);
  }

  // D：OEC 效期
  if (typeKey === 'oec' && readable) {
    const validity = findOecValidity(text);
    // OFW Pass 效期跟著合約，沒有明寫日期時不套用 60 天推估
    if (!validity || (validity.estimated && /OFW\s+PASS/i.test(text))) add('oec_date_not_found', 'info');
    else {
      extracted.expiryDate = validity.validUntil;
      extracted.expirySource = validity.estimated ? 'oec_issued' : 'oec';
      const data = { validUntil: validity.validUntil, estimated: validity.estimated, ...(validity.issuedOn ? { issuedOn: validity.issuedOn } : {}) };
      const { days, status } = validityStatus(today, validity.validUntil, OEC_WARN_DAYS);
      if (status === 'expired') add('oec_expired', 'warn', data);
      else if (status === 'expiring') add('oec_expiring', 'warn', { ...data, days });
      else add('oec_valid', 'pass', data);
    }
  }

  // PSA 出生證明上註記「Late Registration／Delayed Registration」→ 這位工作者還要補收「出生逾10年補登證明」。
  // 只記在 extracted，由 hr-document-precheck-store 套用到文件適用性（不新增提示，避免干擾審核）。
  if (typeKey === 'psa_birth' && readable && /(?:LATE|DELAYED)\s*REGISTRATION|LATE\s*REGISTERED/i.test(text)) extracted.lateRegistration = true;

  // 國民身分證正反面
  if (typeKey === 'national_id' && readable) {
    const front = /APELYIDO|LAST\s+NAME|MGA\s+PANGALAN|GIVEN\s+NAMES?|GITNANG/i.test(text);
    const backHits = [/KASARIAN/i, /\bSEX\b/i, /BLOOD|DUGO/i, /MARITAL|KALAGAYAN/i, /PLACE\s+OF\s+BIRTH|LUGAR\s+NG/i].filter(re => re.test(text)).length;
    if (front) { extracted.side = 'front'; add('id_front', 'pass'); }
    else if (backHits >= 2) { extracted.side = 'back'; add('id_back_only', 'warn'); }
  }

  // 姓名：護照優先用 MRZ（沒有 OCR 雜訊），其他文件用全文
  if (worker.name && readable) {
    const nameSource = mrz && (mrz.surname || mrz.givenNames) ? `${mrz.surname} ${mrz.givenNames}\n${text}` : text;
    const result = matchName(worker.name, nameSource);
    if (result) {
      const surnameOk = result.surnameFound !== false;
      const givenOk = result.givenTotal === 0 || result.givenFound > 0;
      if (surnameOk && givenOk && (result.surnameFound || result.givenFound)) add('name_match', 'pass');
      else if (result.surnameFound || result.givenFound) add('name_partial', 'info', { surname: !!result.surnameFound, given: result.givenFound > 0 });
      // 校準時找不到姓名的 31 份裡 24 份其實核准了（OCR 把名字讀壞），所以只當作提醒
      else add('name_not_found', 'info');
    }
  }

  return { version: PRECHECK_VERSION, findings, extracted };
}

// 整體燈號（給列表徽章用）：有 warn → warn；全是 pass → pass；其他 → info
export function precheckLevel(findings = []) {
  if (findings.some(f => f.level === 'warn')) return 'warn';
  if (findings.length && findings.every(f => f.level === 'pass')) return 'pass';
  return 'info';
}

// 工作者本人只看「自己能處理」的提示（重拍、交錯項目、過期），不顯示姓名比對、重複檔案等審核用資訊
// （E-registration 上的護照過期，工作者自己到 DMW 網站更新即可，所以也給工作者看；簽證、OEC 由仲介辦理，只給審核者看）
export const WORKER_VISIBLE_CODES = new Set(['unreadable', 'type_mismatch', 'id_back_only', 'passport_expired', 'passport_expiring', 'nbi_expired', 'nbi_expiring',
  'sheet_passport_expired', 'sheet_passport_mismatch']);

// check：{ status, level, findings, extracted, autofill }；audience：'reviewer'｜'worker'
export function precheckForAudience(check, audience) {
  if (!check) return null;
  if (audience === 'reviewer') return check;
  if (audience !== 'worker') return null;
  const findings = (check.findings || []).filter(f => WORKER_VISIBLE_CODES.has(f.code));
  return { status: check.status, level: findings.length ? precheckLevel(findings) : null, findings, extracted: {}, autofill: null };
}

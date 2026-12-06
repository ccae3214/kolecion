// 個人文件 OCR 預檢規則。純函式：輸入 OCR 文字與工人資料，輸出「提示」清單。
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
import { findMrz } from './hr-document-mrz.js';
import { splitPersonName } from './person-name.js';

export const PRECHECK_VERSION = 1;
export const MIN_TEXT_CHARS = 80;
export const PASSPORT_MIN_MONTHS = 6;
export const NBI_WARN_DAYS = 90;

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
  { group: 'worker_sheet', types: ['e_registration', 'dmw_info_sheet'], re: /INFORMATION\s+SHEET|E-?\s*REGISTRATION|WORKER\s+INFORMATION/i },
  { group: 'birth', types: ['psa_birth', 'psa_child_birth', 'lcr_form_1a'], re: /LIVE\s*BIRTH|FACTS\s+OF\s+BIRTH|REGISTRY\s+BOOK\s+OF\s+BIRTH/i },
  { group: 'marriage', types: ['psa_marriage'], re: /CERTIFICATE\s+OF\s+MARRIAGE/i },
  { group: 'cenomar', types: ['psa_cenomar'], re: /NO\s+MARRIAGE|INDICES\s+OF\s+MARRIAGES?|ADVISORY\s+ON\s+MARRIAGES?|NOT\s+BEEN\s+ENROLLED|CENOMAR/i },
  { group: 'voter', types: ['voter_id'], re: /COMMISSION\s+ON\s+ELECTIONS|COMELEC|VOTER/i, strong: /COMMISSION\s+ON\s+ELECTIONS|COMELEC/i },
  { group: 'tesda', types: ['tesda_nc2'], re: /\bTESDA\b|TECHNICAL\s+EDUCATION|NATIONAL\s+CERTIFICATE|CERTIFICATE\s+OF\s+COMPETENCY/i, strong: /TECHNICAL\s+EDUCATION|NATIONAL\s+CERTIFICATE|CERTIFICATE\s+OF\s+COMPETENCY/i },
  { group: 'tin', types: ['tin_id'], re: /INTERNAL\s+REVENUE|\bBIR\b|TAXPAYER/i, strong: /INTERNAL\s+REVENUE|TAXPAYER/i },
  { group: 'boi', types: ['boi_travel_record'], re: /BUREAU\s+OF\s+IMMIGRATION|TRAVEL\s+RECORDS?|IMMIGRATION/i },
  { group: 'sss', types: ['sss_contribution'], re: /SOCIAL\s+SECURITY|\bSSS\b|CONTRIBUTIONS?/i },
  { group: 'medical', types: ['medical'], re: /MEDICAL|LABORATORY|PHYSICAL\s+EXAMINATION/i },
];
// 只在「讀不到本類指紋」時，才拿來判斷是不是交錯文件的強指紋（避免一般字眼誤判）。
// fp.strong：判斷交錯時改用的較嚴格條件（e-Registration 等表格本身就有 PASSPORT、BIR、TESDA、VOTER 欄位）
const STRONG_GROUPS = new Set(['passport', 'nbi', 'national_id', 'peos', 'birth', 'marriage', 'cenomar', 'voter', 'tesda', 'tin']);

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

// 找出文字裡的日期（月份英文縮寫 DD, YYYY；或 MM/DD/YYYY、MM-DD-YYYY——菲律賓文件慣用月在前）
export function findDates(text) {
  const out = [];
  const named = /\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*\.?\s*(\d{1,2})\s*,?\s*((?:19|20)\d{2})\b/gi;
  for (const m of String(text || '').matchAll(named)) {
    const date = iso(Number(m[3]), MONTHS[m[1].toUpperCase()], Number(m[2]));
    if (date) out.push({ date, index: m.index });
  }
  const numeric = /\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2})\b/g;
  for (const m of String(text || '').matchAll(numeric)) {
    const date = iso(Number(m[3]), Number(m[1]), Number(m[2]));
    if (date) out.push({ date, index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

// NBI：「VALID UNTIL」所在行與後 3 行內的日期，取最晚的
export function findNbiValidUntil(text) {
  const lines = String(text || '').split(/\r?\n/);
  let best = null;
  lines.forEach((line, index) => {
    if (!/UNTIL|VALID\s*UN/i.test(line)) return;
    const windowText = lines.slice(index, index + 4).join('\n');
    for (const { date } of findDates(windowText)) if (!best || date > best) best = date;
  });
  return best;
}

const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
const addMonths = (isoDate, months) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, d));
  return date.toISOString().slice(0, 10);
};
export const maskDocumentNumber = value => (value ? `${'•'.repeat(Math.max(0, value.length - 3))}${value.slice(-3)}` : null);

function detectGroups(text) {
  return FINGERPRINTS.filter(fp => fp.re.test(text));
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
  // 優先指出最值得注意的那一筆：被退回過 > 別的工人 > 同一工人的其他項目
  const relevant = duplicates.filter(dup => !dup.sameRequirement || dup.decision === 'returned');
  if (relevant.length) {
    const rank = dup => (dup.sameRequirement ? 0 : !dup.sameWorker ? 1 : 2);
    const first = [...relevant].sort((a, b) => rank(a) - rank(b))[0];
    // 別的工人也交過同一個檔案、或重交被退回的同一檔案 → warn；同一工人放在不同項目 → info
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
  const mrz = isPassport ? [findMrz(text), findMrz(ocr.mrzText)].filter(Boolean).sort((a, b) => Number(b.valid) - Number(a.valid))[0] || null : null;
  const readable = textChars(text) >= MIN_TEXT_CHARS || !!mrz?.valid;
  // 讀不出字不代表文件有問題（手機翻拍、反光），只請人工確認
  if (!readable) add('unreadable', 'info', { chars: textChars(text) });

  // 文件種類
  const detected = detectGroups(`${text}\n${ocr.mrzText || ''}`);
  const own = FINGERPRINTS.find(fp => fp.types.includes(typeKey));
  if (own && readable) {
    if (detected.some(fp => fp.group === own.group) || (isPassport && mrz)) add('type_match', 'pass');
    else {
      const all = `${text}
${ocr.mrzText || ''}`;
      const other = detected.find(fp => STRONG_GROUPS.has(fp.group) && fp.group !== own.group && (!fp.strong || fp.strong.test(all)));
      if (other) add('type_mismatch', 'warn', { detected: other.types[0] });
      else add('type_unconfirmed', 'info');
    }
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
    if (mrz?.birthDateValid && worker.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(worker.birthDate)) {
      extracted.birthDate = mrz.birthDate;
      add(mrz.birthDate === worker.birthDate ? 'birth_date_match' : 'birth_date_mismatch', mrz.birthDate === worker.birthDate ? 'pass' : 'warn',
        { documentDate: mrz.birthDate, profileDate: worker.birthDate });
    }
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

// 工人本人只看「自己能處理」的提示（重拍、交錯項目、過期），不顯示姓名比對、重複檔案等審核用資訊
export const WORKER_VISIBLE_CODES = new Set(['unreadable', 'type_mismatch', 'id_back_only', 'passport_expired', 'passport_expiring', 'nbi_expired', 'nbi_expiring']);

// check：{ status, level, findings, extracted, autofill }；audience：'reviewer'｜'worker'
export function precheckForAudience(check, audience) {
  if (!check) return null;
  if (audience === 'reviewer') return check;
  if (audience !== 'worker') return null;
  const findings = (check.findings || []).filter(f => WORKER_VISIBLE_CODES.has(f.code));
  return { status: check.status, level: findings.length ? precheckLevel(findings) : null, findings, extracted: {}, autofill: null };
}

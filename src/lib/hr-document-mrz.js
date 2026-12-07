// 護照 MRZ（底部兩行機器可讀碼，ICAO 9303 TD3 格式，每行 44 字）解析與檢查碼驗證。純函式，不碰資料庫。
//
//   第 1 行：P + 類別 + 發照國(3) + 姓<<名<中間名<<<…
//   第 2 行：護照號碼(9)+檢查碼、國籍(3)、生日 YYMMDD+檢查碼、性別、到期日 YYMMDD+檢查碼、選填(14)+檢查碼、總檢查碼
//
// OCR 常把 '<' 讀成 K／«、把 0 讀成 O 等；必須是數字的位置會自動修正，再用檢查碼確認，
// 所以只要檢查碼對得上，讀出的號碼與日期就可以信任。第 1 行（姓名）沒有檢查碼，只能模糊比對。

const VALUE = ch => (ch === '<' ? 0 : /[0-9]/.test(ch) ? ch.charCodeAt(0) - 48 : /[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : -1);

// ICAO 檢查碼：權重 7,3,1 循環，總和 mod 10。含非法字元回傳 -1。
export function mrzCheckDigit(text) {
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) {
    const value = VALUE(text[i]);
    if (value < 0) return -1;
    sum += value * [7, 3, 1][i % 3];
  }
  return sum % 10;
}

// 必須是數字的位置：OCR 常見的字母誤讀換回數字
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', G: '6', B: '8', A: '4' };
const digits = text => text.replace(/[A-Z<]/g, ch => TO_DIGIT[ch] || ch);
// 必須是字母的位置（國籍代碼）：數字誤讀換回字母
const TO_ALPHA = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B', 4: 'A' };
const letters = text => text.replace(/[0-9]/g, ch => TO_ALPHA[ch] || ch);

// 把一行 OCR 文字整理成 MRZ 字元：大寫、去空白、各種角括號／被讀成的符號換成 '<'
export function normalizeMrzLine(line) {
  return String(line || '').toUpperCase()
    .replace(/[«‹〈＜]/g, '<')
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9<]/g, '');
}

function pad44(line) {
  return line.length >= 44 ? line.slice(0, 44) : line + '<'.repeat(44 - line.length);
}

const twoDigitYear = (yy, { future }) => {
  const now = new Date().getUTCFullYear() % 100;
  if (future) return 2000 + yy; // 到期日一定在 2000 年以後
  return yy > now ? 1900 + yy : 2000 + yy;
};

function mrzDate(yymmdd, opts) {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2)); const mm = Number(yymmdd.slice(2, 4)); const dd = Number(yymmdd.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const year = twoDigitYear(yy, opts);
  const date = new Date(Date.UTC(year, mm - 1, dd));
  if (date.getUTCMonth() !== mm - 1) return null;
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

// 第 2 行候選：修正數字欄位後用檢查碼驗證。護照號碼可能含字母（菲律賓：字母+7 位數+字母），
// 所以號碼欄位先試原樣，再試「只把常見誤讀換成數字」。
function parseLine2(raw) {
  const line = pad44(raw);
  const docRaw = line.slice(0, 9);
  const docCheck = digits(line[9]);
  const nationality = letters(line.slice(10, 13));
  const birth = digits(line.slice(13, 19)); const birthCheck = digits(line[19]);
  const sex = line[20] === 'M' || line[20] === 'F' ? line[20] : (line[20] === 'H' ? 'M' : line[20] === 'E' || line[20] === 'P' ? 'F' : '<');
  const expiry = digits(line.slice(21, 27)); const expiryCheck = digits(line[27]);
  const birthOk = mrzCheckDigit(birth) === Number(birthCheck);
  const expiryOk = mrzCheckDigit(expiry) === Number(expiryCheck);
  let documentNumber = null;
  for (const candidate of [docRaw, docRaw.replace(/O/g, '0'), docRaw.slice(0, 1) + digits(docRaw.slice(1, 8)) + docRaw.slice(8)]) {
    if (/^\d$/.test(docCheck) && mrzCheckDigit(candidate) === Number(docCheck)) { documentNumber = candidate.replace(/<+$/, ''); break; }
  }
  return {
    documentNumber, documentNumberValid: !!documentNumber,
    nationality: /^[A-Z<]{3}$/.test(nationality) ? nationality.replace(/</g, '') : null,
    birthDate: birthOk ? mrzDate(birth, { future: false }) : null, birthDateValid: birthOk && !!mrzDate(birth, { future: false }),
    sex: sex === '<' ? null : sex,
    expiryDate: expiryOk ? mrzDate(expiry, { future: true }) : null, expiryDateValid: expiryOk && !!mrzDate(expiry, { future: true }),
  };
}

// 第 1 行：P?發照國 姓<<名。尾端連續的填充字元（< 或被讀成 K/C）去掉。
function parseLine1(raw) {
  const line = raw.replace(/^[PV][A-Z<0-9]?/, '');
  const issuing = letters(line.slice(0, 3)).replace(/</g, '');
  let names = line.slice(3).replace(/[<KC]{3,}$/, '').replace(/<+$/, '');
  const [surname = '', given = ''] = names.split(/<<+/);
  return {
    issuingState: /^[A-Z]{3}$/.test(issuing) ? issuing : null,
    surname: surname.replace(/</g, ' ').trim(),
    givenNames: given.replace(/</g, ' ').trim(),
    namesRaw: names,
  };
}

const LINE2_SHAPE = /^[A-Z0-9<]{9}[0-9OIZSBGQDL][A-Z0-9<]{3}[0-9OIZSBGQDLT]{6}[0-9OIZSBGQDLT][MFHEP<][0-9OIZSBGQDLTU]{6}[0-9OIZSBGQDLT]/;

// 從一段 OCR 文字裡找出 MRZ。回傳 null 表示沒找到第 2 行（找不到 MRZ）。
// valid：號碼、生日、到期日三個檢查碼都對（可信任）。
// kind：'V' 只認第 1 行以 V 開頭的簽證 MRZ（同一張掃描常連護照資料頁一起掃進來，避免讀成護照的 MRZ）。
// 簽證（MRV）第 2 行的版面與護照相同，到期日欄位就是簽證效期。
export function findMrz(text, { kind } = {}) {
  // 第 2 行前 28 字就含號碼、國籍、生日、性別、到期日；後半段（選填欄位）沒讀到也沒關係
  const lines = String(text || '').split(/\r?\n/).map(normalizeMrzLine).filter(line => line.length >= 28);
  let best = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!LINE2_SHAPE.test(line)) continue;
    const parsed = parseLine2(line);
    const score = Number(parsed.documentNumberValid) + Number(parsed.birthDateValid) + Number(parsed.expiryDateValid);
    if (best && score <= best.score) continue;
    // 第 1 行通常就在上一行；以 P 開頭、含 << 的最像
    const line1 = kind
      ? [lines[i - 1], lines[i - 2]].find(candidate => candidate && candidate.startsWith(kind) && /<</.test(candidate)) || ''
      : [lines[i - 1], lines[i - 2]].find(candidate => candidate && /^P/.test(candidate) && /<</.test(candidate))
        || [lines[i - 1]].find(candidate => candidate && /<</.test(candidate)) || '';
    if (kind && !line1) continue;
    best = { score, ...parsed, ...(line1 ? parseLine1(line1) : { issuingState: null, surname: '', givenNames: '', namesRaw: '' }) };
  }
  if (!best) return null;
  const { score, ...result } = best;
  return { ...result, valid: score === 3 };
}

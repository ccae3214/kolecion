import test from 'node:test';
import assert from 'node:assert/strict';
import { findDates, findNbiValidUntil, matchName, maskDocumentNumber, precheckDocument, precheckLevel } from '../src/lib/hr-document-precheck.js';
import { mrzCheckDigit } from '../src/lib/hr-document-mrz.js';

const TODAY = '2026-12-06';
const codes = result => result.findings.map(f => f.code);
const finding = (result, code) => result.findings.find(f => f.code === code);
const ok = (text, extra = {}) => ({ ok: true, text, mrzText: '', source: 'image', ...extra });
const filler = 'REPUBLIC OF THE PHILIPPINES OFFICIAL DOCUMENT GOVERNMENT ISSUED RECORD COPY FOR VERIFICATION';

function passportMrz({ doc = 'P1234567A', birth = '900305', expiry = '310304', surname = 'DELA<CRUZ', given = 'MARIA<CLARA' } = {}) {
  const line1 = `P<PHL${surname}<<${given}`.padEnd(44, '<');
  const line2 = `${doc}${mrzCheckDigit(doc)}PHL${birth}${mrzCheckDigit(birth)}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<');
  return `${line1}\n${line2}`;
}

test('日期：月份英文與 MM/DD/YYYY 都能讀，不合法的日期略過', () => {
  assert.deepEqual(findDates('Valid Until: SEPTEMBER 14, 2027 and 02/30/2027 and 03/04/2027').map(d => d.date), ['2027-09-14', '2027-03-04']);
  assert.deepEqual(findDates('JUL 05,2026').map(d => d.date), ['2026-07-05']);
});

test('NBI：只取 VALID UNTIL 附近的日期，同一行並列出生日期時取最晚的', () => {
  const text = 'NBI CLEARANCE\nOR Date 01/02/2026\nDATE OF BIRTH VALID UNTIL\nJUL 05, 1995 SEP 14, 2027\nNO RECORD';
  assert.equal(findNbiValidUntil(text), '2027-09-14');
  assert.equal(findNbiValidUntil('NBI CLEARANCE\nIssued June 1, 2026'), null);
});

test('NBI 預檢：有效、快過期、已過期、讀不到日期', () => {
  const nbi = date => ok(`${filler}\nNBI CLEARANCE\nNBI ID NO VALID UNTIL\nX123 ${date}\nDELA CRUZ MARIA`);
  assert.ok(codes(precheckDocument({ typeKey: 'nbi_clearance', ocr: nbi('October 1, 2027'), today: TODAY })).includes('nbi_valid'));
  const soon = precheckDocument({ typeKey: 'nbi_clearance', ocr: nbi('January 15, 2027'), today: TODAY });
  assert.equal(finding(soon, 'nbi_expiring').data.days, 40);
  assert.equal(soon.extracted.expiryDate, '2027-01-15');
  assert.ok(codes(precheckDocument({ typeKey: 'nbi_clearance', ocr: nbi('June 30, 2026'), today: TODAY })).includes('nbi_expired'));
  assert.ok(codes(precheckDocument({ typeKey: 'nbi_clearance', ocr: ok(`${filler}\nNBI CLEARANCE`), today: TODAY })).includes('nbi_date_not_found'));
});

test('護照：MRZ 有效 → 讀出到期日、遮蔽號碼、比對生日與姓名', () => {
  const result = precheckDocument({
    typeKey: 'passport_new', ocr: ok('', { mrzText: passportMrz() }),
    worker: { name: 'Dela Cruz / Maria Clara', birthDate: '1990-03-05' }, today: TODAY,
  });
  assert.deepEqual(result.extracted, { expiryDate: '2031-03-04', expirySource: 'mrz', documentNumberMasked: '••••••67A', birthDate: '1990-03-05' });
  assert.deepEqual(codes(result).sort(), ['birth_date_match', 'name_match', 'passport_valid', 'type_match']);
  assert.equal(precheckLevel(result.findings), 'pass');
});

test('護照：不滿 6 個月、已過期、生日不符都會提醒', () => {
  const expiring = precheckDocument({ typeKey: 'passport_old', ocr: ok('', { mrzText: passportMrz({ expiry: '270301' }) }), today: TODAY });
  assert.equal(finding(expiring, 'passport_expiring').level, 'warn');
  const expired = precheckDocument({ typeKey: 'passport_old', ocr: ok('', { mrzText: passportMrz({ expiry: '260101' }) }), today: TODAY });
  assert.ok(codes(expired).includes('passport_expired'));
  const mismatch = precheckDocument({ typeKey: 'passport_new', ocr: ok('', { mrzText: passportMrz() }), worker: { birthDate: '1990-05-03' }, today: TODAY });
  assert.deepEqual(finding(mismatch, 'birth_date_mismatch').data, { documentDate: '1990-03-05', profileDate: '1990-05-03' });
});

test('護照：讀不到 MRZ 只提示人工確認，不會亂填到期日', () => {
  const result = precheckDocument({ typeKey: 'passport_new', ocr: ok(`${filler}\nPASAPORTE PASSPORT`), today: TODAY });
  assert.ok(codes(result).includes('mrz_not_found'));
  assert.equal(result.extracted.expiryDate, undefined);
});

test('國民身分證：只交背面會提醒，正面通過', () => {
  const back = ok(`${filler}\nKasarian/Sex F  Uri ng Dugo/Blood Type O+\nKalagayang Sibil/Marital Status SINGLE\nLugar ng Kapanganakan/Place of Birth MANILA`);
  const result = precheckDocument({ typeKey: 'national_id', ocr: back, today: TODAY });
  assert.equal(finding(result, 'id_back_only').level, 'warn');
  assert.equal(result.extracted.side, 'back');
  const front = ok(`${filler}\nREPUBLIKA NG PILIPINAS\nApelyido/Last Name DELA CRUZ\nMga Pangalan/Given Names MARIA CLARA\nGitnang Apelyido/Middle Name SANTOS`);
  const frontResult = precheckDocument({ typeKey: 'national_id', ocr: front, worker: { name: 'Dela Cruz / Maria Clara / Santos' }, today: TODAY });
  assert.ok(codes(frontResult).includes('id_front'));
  assert.ok(codes(frontResult).includes('name_match'));
});

test('PSA 系列：結婚證書交到出生證明項目會判為交錯；出生證明與 LCR 1A 不互相判錯', () => {
  const marriage = ok(`${filler}\nPHILIPPINE STATISTICS AUTHORITY\nCERTIFICATE OF MARRIAGE`);
  assert.deepEqual(finding(precheckDocument({ typeKey: 'psa_birth', ocr: marriage, today: TODAY }), 'type_mismatch').data, { detected: 'psa_marriage' });
  const birth = ok(`${filler}\nPHILIPPINE STATISTICS AUTHORITY\nCERTIFICATE OF LIVE BIRTH`);
  assert.ok(codes(precheckDocument({ typeKey: 'lcr_form_1a', ocr: birth, today: TODAY })).includes('type_match'));
  const cenomar = ok(`${filler}\nThis is to certify that the name has not been enrolled in the national indices of marriages`);
  assert.ok(codes(precheckDocument({ typeKey: 'psa_cenomar', ocr: cenomar, today: TODAY })).includes('type_match'));
});

test('種類判斷：表格裡的「PASSPORT／BIR」欄位名稱不會被當成交錯文件', () => {
  const sheet = ok(`${filler}\nPassport No. ______ BIR TIN ______ Voter's ID ______ TESDA ______`);
  const result = precheckDocument({ typeKey: 'e_registration', ocr: sheet, today: TODAY });
  assert.ok(codes(result).includes('type_unconfirmed'));
  assert.ok(!codes(result).includes('type_mismatch'));
});

test('讀不出字：提示人工確認；大頭照不做文字檢查', () => {
  assert.deepEqual(codes(precheckDocument({ typeKey: 'tin_id', ocr: ok('a b c'), today: TODAY })), ['unreadable']);
  assert.deepEqual(codes(precheckDocument({ typeKey: 'photos', ocr: ok(''), today: TODAY })), []);
  assert.deepEqual(precheckDocument({ typeKey: 'tin_id', ocr: { ok: false, code: 'ocr_unavailable' }, today: TODAY }).findings,
    [{ code: 'ocr_failed', level: 'info', data: { reason: 'ocr_unavailable' } }]);
});

test('重複檔案：只出一筆；別的工人交過 → warn，同一工人別的項目 → info，同項目重傳未退回的版本 → 不提示', () => {
  const ocr = ok(`${filler}\nBUREAU OF INTERNAL REVENUE TAXPAYER`);
  const other = precheckDocument({ typeKey: 'tin_id', ocr, today: TODAY, duplicates: [
    { typeKey: 'tin_id', sameWorker: true, sameRequirement: false, decision: 'approved' },
    { typeKey: 'passport_new', sameWorker: false, sameRequirement: false, decision: 'approved' },
  ] });
  const dups = other.findings.filter(f => f.code === 'duplicate_file');
  assert.equal(dups.length, 1);
  assert.deepEqual(dups[0], { code: 'duplicate_file', level: 'warn', data: { count: 2, typeKey: 'passport_new', sameWorker: false, sameRequirement: false, decision: 'approved' } });
  const self = precheckDocument({ typeKey: 'tin_id', ocr, today: TODAY, duplicates: [{ typeKey: 'nbi_clearance', sameWorker: true, sameRequirement: false, decision: null }] });
  assert.equal(finding(self, 'duplicate_file').level, 'info');
  const resubmit = precheckDocument({ typeKey: 'tin_id', ocr, today: TODAY, duplicates: [{ typeKey: 'tin_id', sameWorker: true, sameRequirement: true, decision: null }] });
  assert.equal(finding(resubmit, 'duplicate_file'), undefined);
  const returned = precheckDocument({ typeKey: 'tin_id', ocr, today: TODAY, duplicates: [{ typeKey: 'tin_id', sameWorker: true, sameRequirement: true, decision: 'returned' }] });
  assert.equal(finding(returned, 'duplicate_file').level, 'warn');
});

test('姓名比對：容許 OCR 錯一個字、重音符號；非拉丁名字不比對', () => {
  assert.deepEqual(matchName('Peñaflor / José Mari', 'PENAFL0R JOSE MARl'), { surnameFound: true, givenFound: 1, givenTotal: 2, middleFound: 0, middleTotal: 0 });
  assert.equal(matchName('王小明', 'ANYTHING'), null);
  const missing = precheckDocument({ typeKey: 'tin_id', ocr: ok(`${filler}\nBUREAU OF INTERNAL REVENUE\nSANTOS JUAN`), worker: { name: 'Reyes / Ana' }, today: TODAY });
  assert.equal(finding(missing, 'name_not_found').level, 'info');
});

test('遮蔽證件號碼只留後 3 碼', () => {
  assert.equal(maskDocumentNumber('P1234567A'), '••••••67A');
  assert.equal(maskDocumentNumber(null), null);
});

test('整體燈號：有 warn → warn；全 pass → pass；其餘 info', () => {
  assert.equal(precheckLevel([{ level: 'pass' }, { level: 'warn' }]), 'warn');
  assert.equal(precheckLevel([{ level: 'pass' }]), 'pass');
  assert.equal(precheckLevel([{ level: 'pass' }, { level: 'info' }]), 'info');
  assert.equal(precheckLevel([]), 'info');
});

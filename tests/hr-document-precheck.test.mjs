import test from 'node:test';
import assert from 'node:assert/strict';
import { findDates, findNbiValidUntil, matchName, maskDocumentNumber, precheckDocument, precheckForAudience, precheckLevel } from '../src/lib/hr-document-precheck.js';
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
  assert.deepEqual(finding(mismatch, 'birth_date_mismatch').data, { documentDate: '1990-03-05', profileDate: '1990-05-03', source: 'passport' });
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

test('日期：也能讀 YYYY-MM-DD、DD 月份 YYYY，以及 OCR 把 October 讀成 Qctober', () => {
  assert.deepEqual(findDates('1996-07-10 and 05 MAR 2027 and (Qctober 03, 2026').map(d => d.date), ['1996-07-10', '2027-03-05', '2026-10-03']);
  assert.deepEqual(findDates('ENTRY BEFORE 2027/03/05').map(d => d.date), ['2027-03-05']);
});

test('A｜PEOS：讀出完成日；讀不到只提示人工確認；未來的日期當作讀錯', () => {
  const peos = date => ok(`${filler}\nDEPARTMENT OF MIGRANT WORKERS\nPRE - EMPLOYMENT ORIENTATION SEMINAR\nNAME DELA CRUZ, MARIA CLARA\nCOMPLETION DATE ${date}\n2025112333092`);
  const done = precheckDocument({ typeKey: 'peos', ocr: peos('September 27, 2026'), worker: { name: 'Dela Cruz / Maria Clara' }, today: TODAY });
  assert.deepEqual(finding(done, 'peos_completed'), { code: 'peos_completed', level: 'pass', data: { date: '2026-09-27' } });
  assert.equal(done.extracted.completedOn, '2026-09-27');
  assert.ok(codes(precheckDocument({ typeKey: 'peos', ocr: peos('soon'), today: TODAY })).includes('peos_date_not_found'));
  assert.ok(codes(precheckDocument({ typeKey: 'peos', ocr: peos('January 3, 2027'), today: TODAY })).includes('peos_date_not_found'));
});

const sheet = ({ birth = '1990-03-05', passport = 'P ASSPORT P1234567A 2031-03-04' } = {}) => ok(`WORKER ' S INFORMA TION SHEET\n2019012901745\nMARIA CLARA DELA CRUZ\nP ersonal Information\nDate of ${birth} Age: 36\nBi rth\nGender: Female\nIdenti fication Type Identi fication No Expi ry Date\n${passport}\nPAG-IBIG 121260021096 1900-01-01\n${filler}`);

test('A｜E-registration／DMW Info Sheet：生日比對履歷、讀出登記的護照；護照已過期會提醒（工人也看得到）', () => {
  const same = precheckDocument({ typeKey: 'e_registration', ocr: sheet(), worker: { name: 'Dela Cruz / Maria Clara', birthDate: '1990-03-05' }, today: TODAY });
  assert.deepEqual(codes(same).sort(), ['birth_date_match', 'name_match', 'type_match']);
  assert.deepEqual(same.extracted, { birthDate: '1990-03-05', passportExpiry: '2031-03-04', passportNumberMasked: '••••••67A' });
  const differs = precheckDocument({ typeKey: 'dmw_info_sheet', ocr: sheet({ birth: '1990-03-06' }), worker: { birthDate: '1990-03-05' }, today: TODAY });
  assert.deepEqual(finding(differs, 'birth_date_mismatch').data, { documentDate: '1990-03-06', profileDate: '1990-03-05', source: 'sheet' });
  const old = precheckDocument({ typeKey: 'e_registration', ocr: sheet({ passport: 'PASSPORT EB1234567 2019-05-01' }), today: TODAY });
  assert.deepEqual(finding(old, 'sheet_passport_expired'), { code: 'sheet_passport_expired', level: 'warn', data: { expiryDate: '2019-05-01' } });
  assert.deepEqual(precheckForAudience({ status: 'done', findings: old.findings }, 'worker').findings.map(f => f.code), ['sheet_passport_expired']);
});

test('A｜資料表交成護照照片：判為交錯文件', () => {
  const result = precheckDocument({ typeKey: 'e_registration', ocr: ok(`${filler}\n${passportMrz()}`), today: TODAY });
  assert.deepEqual(finding(result, 'type_mismatch').data, { detected: 'passport_new' });
});

function visaMrz({ expiry = '270305', doc = 'P1234567A' } = {}) {
  return `${'V<TWNDELA<CRUZ<<MARIA<CLARA'.padEnd(44, '<')}\n${`${doc}${mrzCheckDigit(doc)}PHL900305${mrzCheckDigit('900305')}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<')}`;
}

test('C｜簽證：MRZ 讀出效期、生日、護照號碼；30 天內到期與過期會提醒', () => {
  const result = precheckDocument({ typeKey: 'visa', ocr: ok(`${filler}\nRESIDENT VISA`, { mrzText: visaMrz() }), worker: { name: 'Dela Cruz / Maria Clara', birthDate: '1990-03-05' }, today: TODAY });
  assert.deepEqual(codes(result).sort(), ['birth_date_match', 'name_match', 'type_match', 'visa_valid']);
  assert.deepEqual(result.extracted, { expiryDate: '2027-03-05', expirySource: 'visa_mrz', birthDate: '1990-03-05', passportNumberMasked: '••••••67A' });
  assert.equal(finding(precheckDocument({ typeKey: 'visa', ocr: ok(filler, { mrzText: visaMrz({ expiry: '261220' }) }), today: TODAY }), 'visa_expiring').data.days, 14);
  assert.ok(codes(precheckDocument({ typeKey: 'visa', ocr: ok(filler, { mrzText: visaMrz({ expiry: '261201' }) }), today: TODAY })).includes('visa_expired'));
});

test('C｜簽證：沒有 MRZ 時讀 ENTRY BEFORE；只有護照 MRZ 不會被當成簽證效期', () => {
  const text = ok(`${filler}\n中華民國簽證 VISA\nENTRY BEFORE 入境限期\n2027/02/01\nPASSPORT NO. P7654321B`);
  const result = precheckDocument({ typeKey: 'visa', ocr: text, today: TODAY });
  assert.equal(finding(result, 'visa_valid').data.validUntil, '2027-02-01');
  assert.equal(result.extracted.expirySource, 'visa_text');
  assert.equal(result.extracted.passportNumberMasked, '••••••21B');
  const passportOnly = precheckDocument({ typeKey: 'visa', ocr: ok(`${filler}\nVISA`, { mrzText: passportMrz() }), today: TODAY });
  assert.ok(codes(passportOnly).includes('visa_date_not_found'));
});

test('C｜合約：表頭相符；簽證交到合約項目判為交錯', () => {
  const contract = ok(`${filler}\nEMPLOYMENT CONTRACT FOR FOREIGN WORKERS\nMONTHLY SALARY NTD 29,500\nVISA FEE AND AIRFARE`);
  assert.ok(codes(precheckDocument({ typeKey: 'contract', ocr: contract, today: TODAY })).includes('type_match'));
  const visa = ok(`${filler}\nRESIDENT VISA\nENTRY BEFORE 2027/02/01`);
  assert.deepEqual(finding(precheckDocument({ typeKey: 'contract', ocr: visa, today: TODAY }), 'type_mismatch').data, { detected: 'visa' });
});

test('D｜OEC：有 VALID UNTIL 用它；只有簽發日推估 60 天；OFW Pass 不推估', () => {
  const oec = body => ok(`${filler}\nDEPARTMENT OF MIGRANT WORKERS\nOVERSEAS EMPLOYMENT CERTIFICATE\n${body}`);
  assert.deepEqual(finding(precheckDocument({ typeKey: 'oec', ocr: oec('VALID UNTIL: 01/31/2027'), today: TODAY }), 'oec_valid').data, { validUntil: '2027-01-31', estimated: false });
  const estimated = precheckDocument({ typeKey: 'oec', ocr: oec('DATE ISSUED: October 15, 2026'), today: TODAY });
  assert.deepEqual(finding(estimated, 'oec_expiring').data, { validUntil: '2026-12-14', estimated: true, issuedOn: '2026-10-15', days: 8 });
  assert.equal(estimated.extracted.expirySource, 'oec_issued');
  assert.ok(codes(precheckDocument({ typeKey: 'oec', ocr: oec('DATE ISSUED: August 1, 2026'), today: TODAY })).includes('oec_expired'));
  assert.ok(codes(precheckDocument({ typeKey: 'oec', ocr: ok(`${filler}\nOFW PASS\nDATE ISSUED: August 1, 2026`), today: TODAY })).includes('oec_date_not_found'));
});

test('PSA 出生證明：註記 Late Registration（逾期補登）才標記需要補登證明；一般出生證明與其他文件不標記', () => {
  const normal = ok(`${filler}\nPHILIPPINE STATISTICS AUTHORITY\nCERTIFICATE OF LIVE BIRTH`);
  const late = ok(`${filler}\nPHILIPPINE STATISTICS AUTHORITY\nCERTIFICATE OF LIVE BIRTH\nREMARKS: LATE REGISTRATION`);
  const delayed = ok(`${filler}\nPHILIPPINE STATISTICS AUTHORITY\nCERTIFICATE OF LIVE BIRTH\nDelayed Registration of Birth`);
  assert.equal(precheckDocument({ typeKey: 'psa_birth', ocr: normal, today: TODAY }).extracted.lateRegistration, undefined);
  assert.equal(precheckDocument({ typeKey: 'psa_birth', ocr: late, today: TODAY }).extracted.lateRegistration, true);
  assert.equal(precheckDocument({ typeKey: 'psa_birth', ocr: delayed, today: TODAY }).extracted.lateRegistration, true);
  // 子女的出生證明、LCR 1A 有同樣字樣也不能影響工人本人的補登判斷
  assert.equal(precheckDocument({ typeKey: 'psa_child_birth', ocr: late, today: TODAY }).extracted.lateRegistration, undefined);
  assert.equal(precheckDocument({ typeKey: 'lcr_form_1a', ocr: late, today: TODAY }).extracted.lateRegistration, undefined);
});

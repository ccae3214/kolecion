import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { attachDocumentChecks, autofillPassportExpiry, crossCheckDocument, precheckAudience, runDocumentCheck, AUTOFILL_ACTOR } from '../src/lib/hr-document-precheck-store.js';
import { precheckForAudience } from '../src/lib/hr-document-precheck.js';
import { mrzCheckDigit } from '../src/lib/hr-document-mrz.js';

// 假的資料庫：依 SQL 開頭比對回應，並記下每一次查詢
function fakeDb(handlers) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      for (const [pattern, reply] of handlers) if (pattern.test(sql)) return typeof reply === 'function' ? reply(sql, params) : reply;
      return { rows: [], rowCount: 0 };
    },
  };
}

const KEY = randomBytes(32);
function encrypt(buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', KEY, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return { iv, auth_tag: cipher.getAuthTag(), encrypted_data: encrypted };
}

function mrz({ surname = 'DELA<CRUZ', given = 'MARIA<CLARA', birth = '900305', expiry = '310304' } = {}) {
  const doc = 'P1234567A';
  return `${`P<PHL${surname}<<${given}`.padEnd(44, '<')}\n${`${doc}${mrzCheckDigit(doc)}PHL${birth}${mrzCheckDigit(birth)}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<')}`;
}

test('自動填入：只限新護照的 MRZ 到期日；已有日期不覆蓋，相同回報 same、不同回報 mismatch', async () => {
  const extracted = { expiryDate: '2031-03-04', expirySource: 'mrz' };
  assert.equal(await autofillPassportExpiry(fakeDb([]), { typeKey: 'passport_old', workerId: 1, extracted }), null);
  assert.equal(await autofillPassportExpiry(fakeDb([]), { typeKey: 'passport_new', workerId: 1, extracted: { expiryDate: '2027-01-01', expirySource: 'nbi' } }), null);

  const same = fakeDb([[/^SELECT to_char\(completed_on/, { rows: [{ completed_on: '2031-03-04' }] }]]);
  assert.deepEqual(await autofillPassportExpiry(same, { typeKey: 'passport_new', workerId: 1, extracted }), { stepKey: 'passport_expiry', date: '2031-03-04', result: 'same', existing: '2031-03-04' });
  const differs = fakeDb([[/^SELECT to_char\(completed_on/, { rows: [{ completed_on: '2030-01-01' }] }]]);
  const mismatch = await autofillPassportExpiry(differs, { typeKey: 'passport_new', workerId: 1, extracted });
  assert.equal(mismatch.result, 'mismatch');
  assert.ok(!differs.calls.some(call => /^INSERT/.test(call.sql)), '已有日期時不能寫入');
});

test('自動填入：沒有日期時寫入工作者層級的進度，並記一筆案件活動', async () => {
  const db = fakeDb([[/^INSERT INTO hr_worker_progress_steps/, { rows: [], rowCount: 1 }]]);
  const result = await autofillPassportExpiry(db, { typeKey: 'passport_new', workerId: 7, extracted: { expiryDate: '2031-03-04', expirySource: 'mrz' } });
  assert.deepEqual(result, { stepKey: 'passport_expiry', date: '2031-03-04', result: 'filled' });
  const insert = db.calls.find(call => /^INSERT INTO hr_worker_progress_steps/.test(call.sql));
  assert.deepEqual(insert.params, [7, 'passport_expiry', '2031-03-04', AUTOFILL_ACTOR]);
  assert.match(insert.sql, /WHERE hr_worker_progress_steps\.completed_on IS NULL/);
  assert.ok(db.calls.some(call => /^INSERT INTO hr_case_activity/.test(call.sql)));
});

function submissionDb({ typeKey = 'passport_new', name = 'Dela Cruz / Maria Clara', birthDate = '1990-03-05', existingExpiry = null } = {}) {
  const file = encrypt(Buffer.from('fake image'));
  return fakeDb([
    [/^SELECT s\.id, s\.requirement_id/, { rows: [{ id: 5, requirement_id: 3, type_key: typeKey, worker_id: 7, worker_name: name, birth_date: birthDate, content_type: 'image/jpeg', sha256: 'abc', ...file }] }],
    [/^SELECT d\.type_key, d\.worker_id=\$2/, { rows: [] }],
    [/^SELECT to_char\(completed_on/, { rows: existingExpiry ? [{ completed_on: existingExpiry }] : [] }],
    [/^INSERT INTO hr_worker_progress_steps/, { rows: [], rowCount: 1 }],
  ]);
}

test('runDocumentCheck：解密、OCR、套規則、自動填入，結果寫回 hr_document_checks', async () => {
  process.env.HR_DOCUMENT_ENCRYPTION_KEY = KEY.toString('base64');
  const db = submissionDb();
  let seen = null;
  const ocr = async (buffer, contentType, { typeKey }) => { seen = { text: buffer.toString(), contentType, typeKey }; return { ok: true, text: '', mrzText: mrz(), ms: 12 }; };
  assert.equal(await runDocumentCheck(db, { submissionId: 5, attempts: 1 }, { ocr, today: '2026-12-06' }), 'done');
  assert.deepEqual(seen, { text: 'fake image', contentType: 'image/jpeg', typeKey: 'passport_new' });
  const update = db.calls.find(call => /^UPDATE hr_document_checks SET status=\$2/.test(call.sql));
  const [, status, level, findings, extracted, autofill] = update.params;
  assert.equal(status, 'done');
  assert.equal(level, 'info'); // passport_expiry_filled 是 info
  assert.deepEqual(JSON.parse(findings).map(f => f.code).sort(), ['birth_date_match', 'name_match', 'passport_expiry_filled', 'passport_valid', 'type_match']);
  assert.equal(JSON.parse(extracted).expiryDate, '2031-03-04');
  assert.equal(JSON.parse(autofill).result, 'filled');
  assert.ok(!findings.includes('P1234567A'), '不存完整證件號碼');
});

test('runDocumentCheck：MRZ 姓名對不上就不自動填入', async () => {
  process.env.HR_DOCUMENT_ENCRYPTION_KEY = KEY.toString('base64');
  const db = submissionDb({ name: 'Reyes / Ana' });
  const ocr = async () => ({ ok: true, text: '', mrzText: mrz(), ms: 1 });
  await runDocumentCheck(db, { submissionId: 5, attempts: 1 }, { ocr, today: '2026-12-06' });
  assert.ok(!db.calls.some(call => /^INSERT INTO hr_worker_progress_steps/.test(call.sql)));
  const update = db.calls.find(call => /^UPDATE hr_document_checks SET status=\$2/.test(call.sql));
  assert.equal(update.params[5], null);
});

test('runDocumentCheck：PDF 解析器忙碌時放回佇列；OCR 逾時先重試，次數用完才記為失敗', async () => {
  process.env.HR_DOCUMENT_ENCRYPTION_KEY = KEY.toString('base64');
  const busy = submissionDb();
  assert.equal(await runDocumentCheck(busy, { submissionId: 5, attempts: 1 }, { ocr: async () => ({ ok: false, code: 'busy' }) }), 'retry');
  assert.ok(busy.calls.some(call => /status='pending', attempts=GREATEST/.test(call.sql)));
  const timeout = submissionDb();
  assert.equal(await runDocumentCheck(timeout, { submissionId: 5, attempts: 1 }, { ocr: async () => ({ ok: false, code: 'timeout' }) }), 'retry');
  const final = submissionDb();
  assert.equal(await runDocumentCheck(final, { submissionId: 5, attempts: 3 }, { ocr: async () => ({ ok: false, code: 'timeout' }) }), 'failed');
  const update = final.calls.find(call => /^UPDATE hr_document_checks SET status=\$2/.test(call.sql));
  assert.equal(update.params[1], 'failed');
  assert.deepEqual(JSON.parse(update.params[3]), [{ code: 'ocr_failed', level: 'info', data: { reason: 'timeout' } }]);
});

test('runDocumentCheck：文件已被刪除就移除待辦', async () => {
  const db = fakeDb([]);
  assert.equal(await runDocumentCheck(db, { submissionId: 99, attempts: 1 }, { ocr: async () => ({ ok: true, text: '' }) }), 'missing');
  assert.ok(db.calls.some(call => /^DELETE FROM hr_document_checks/.test(call.sql)));
});

test('誰看得到：管理者與所屬菲律賓仲介看完整提示，工人只看自己能處理的，其他角色看不到', async () => {
  assert.equal(precheckAudience({ role: 'admin' }, 1), 'reviewer');
  assert.equal(precheckAudience({ role: 'agency', agency_id: 4 }, 4), 'reviewer');
  assert.equal(precheckAudience({ role: 'agency', agency_id: 9 }, 4), null);
  assert.equal(precheckAudience({ role: 'worker', worker_id: 7 }, 4), 'worker');
  assert.equal(precheckAudience({ role: 'employer' }, 4), null);

  const check = { status: 'done', level: 'warn', findings: [
    { code: 'id_back_only', level: 'warn' }, { code: 'name_not_found', level: 'info' },
    { code: 'duplicate_file', level: 'warn', data: { sameWorker: false, typeKey: 'tin_id' } },
  ], extracted: { side: 'back' }, autofill: null };
  assert.deepEqual(precheckForAudience(check, 'worker'), { status: 'done', level: 'warn', findings: [{ code: 'id_back_only', level: 'warn' }], extracted: {}, autofill: null });

  const db = fakeDb([[/FROM hr_document_checks WHERE submission_id = ANY/, { rows: [{ submission_id: '11', ...check }] }]]);
  const out = await attachDocumentChecks(db, {
    principal: { role: 'agency', agency_id: 4 },
    submissions: [{ id: 11, worker_agency_id: 4 }, { id: 12, worker_agency_id: 8 }],
    requirements: [{ id: 3, latest_submission_id: 11, worker_agency_id: 4 }],
  });
  assert.equal(out.submissions[0].precheck.findings.length, 3);
  assert.equal(out.submissions[1].precheck, null);
  assert.equal(out.requirements[0].precheck_level, 'warn');
  const employer = await attachDocumentChecks(db, { principal: { role: 'employer' }, submissions: [{ id: 11 }] });
  assert.equal(employer.submissions[0].precheck, undefined);
});

test('跨文件：E-registration 上的護照號碼或到期日與新護照不同 → 提醒 DMW 資料可能還是舊護照', async () => {
  const db = passportNumber => fakeDb([
    [/documentNumberMasked/, { rows: passportNumber ? [{ masked: passportNumber }] : [] }],
    [/completed_on/, { rows: [{ completed_on: '2031-03-04' }] }],
  ]);
  const extracted = { passportNumberMasked: '••••••67A', passportExpiry: '2031-03-04' };
  assert.deepEqual(await crossCheckDocument(db('••••••67A'), { typeKey: 'e_registration', workerId: 7, extracted }), []);
  const [old] = await crossCheckDocument(db('••••••12B'), { typeKey: 'dmw_info_sheet', workerId: 7, extracted: { passportNumberMasked: '••••••99X', passportExpiry: '2024-01-01' } });
  assert.deepEqual(old, { code: 'sheet_passport_mismatch', level: 'warn', data: { sheetNumber: '••••••99X', sheetDate: '2024-01-01', passportNumber: '••••••12B', recordedDate: '2031-03-04' } });
  assert.deepEqual(await crossCheckDocument(db(null), { typeKey: 'peos', workerId: 7, extracted }), [], '其他文件不比對');
});

test('跨文件：簽證上的護照號碼與新護照比對；還沒有新護照資料就不提示', async () => {
  const db = masked => fakeDb([[/documentNumberMasked/, { rows: masked ? [{ masked }] : [] }]]);
  const extracted = { passportNumberMasked: '••••••67A' };
  assert.deepEqual(await crossCheckDocument(db('••••••67A'), { typeKey: 'visa', workerId: 7, extracted }), [{ code: 'visa_passport_match', level: 'pass' }]);
  assert.deepEqual(await crossCheckDocument(db('••••••12B'), { typeKey: 'visa', workerId: 7, extracted }),
    [{ code: 'visa_passport_mismatch', level: 'warn', data: { visaNumber: '••••••67A', passportNumber: '••••••12B' } }]);
  assert.deepEqual(await crossCheckDocument(db(null), { typeKey: 'visa', workerId: 7, extracted }), []);
});

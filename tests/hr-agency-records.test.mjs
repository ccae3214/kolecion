import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/lib/hr-agency-records.js';

const base = { recordDate: '2026-12-03', employerId: 4, workerId: 9, jobOrderId: 7 };
const clauses = Object.fromEntries(m.EMPLOYER_CONTRACT_CLAUSES.map(key => [key, true]));

test('日期工具：加減日、加年、入國第幾日', () => {
  assert.equal(m.addDays('2026-12-03', 40), '2027-01-12');
  assert.equal(m.diffDays('2026-12-10', '2026-12-03'), 7);
  assert.equal(m.addYears('2026-12-03', 5), '2031-12-03');
  assert.equal(m.addYears('2028-02-29', 5), '2033-03-01');
  assert.equal(m.parseDate('2026-02-30'), undefined);
  assert.equal(m.parseDate(''), null);
  assert.deepEqual(m.entryWindow('2026-01-01', '2026-01-30'), { day: 30, window: 'within_30' });
  assert.deepEqual(m.entryWindow('2026-01-01', '2026-01-31'), { day: 31, window: 'day_31_90' });
  assert.deepEqual(m.entryWindow('2026-01-01', '2026-03-31'), { day: 90, window: 'day_31_90' });
  assert.deepEqual(m.entryWindow('2026-01-01', '2026-04-01'), { day: 91, window: 'after_90' });
  assert.equal(m.entryWindow('', '2026-04-01'), null);
});

test('保存期限：以紀錄日與建檔日較晚者起算 5 年', () => {
  const today = new Date('2026-12-03T08:00:00Z');
  assert.equal(m.retainUntil('2026-01-01', today), '2031-12-03');
  assert.equal(m.retainUntil('2027-02-01', today), '2032-02-01');
  assert.equal(m.canDeleteRecord({ retain_until: '2031-12-03' }, new Date('2031-12-02T00:00:00Z')), false);
  assert.equal(m.canDeleteRecord({ retain_until: '2031-12-03' }, new Date('2031-12-03T00:00:00Z')), true);
  assert.equal(m.canDeleteRecord({}, today), false);
});

test('normalize：共同欄位與必填對象', () => {
  assert.equal(m.normalizeRecordInput({ kind: 'nope' }).error, 'kind_invalid');
  assert.equal(m.normalizeRecordInput({ kind: 'employer_contract', employerId: 4 }).error, 'date_required');
  assert.equal(m.normalizeRecordInput({ kind: 'employer_contract', recordDate: '2026-13-01', employerId: 4 }).error, 'bad_date');
  assert.equal(m.normalizeRecordInput({ kind: 'employer_contract', recordDate: base.recordDate }).error, 'subject_required');
  assert.equal(m.normalizeRecordInput({ kind: 'worker_contract', recordDate: base.recordDate, employerId: 4 }).error, 'subject_required');
  assert.equal(m.normalizeRecordInput({ kind: 'recruitment_pack', recordDate: base.recordDate, employerId: 4 }).error, 'subject_required');
});

test('雇主服務契約（第 20 條）：六項必載事項與親自簽名提醒', () => {
  const { value } = m.normalizeRecordInput({ kind: 'employer_contract', ...base, note: ' 備註 ', data: { clauses: { fees: true, breach_damages: 'true', other: true }, homeCare: true, feeSummary: ' 服務費 ' } });
  assert.equal(value.note, '備註');
  assert.equal(value.data.feeSummary, '服務費');
  assert.deepEqual(Object.keys(value.data.clauses), m.EMPLOYER_CONTRACT_CLAUSES);
  assert.equal(value.data.clauses.fees, true);
  assert.equal(value.data.clauses.breach_damages, true);
  assert.equal(value.data.clauses.payment_refund, false);
  const warnings = m.recordWarnings({ kind: 'employer_contract', data: value.data });
  assert.deepEqual(warnings, [{ code: 'clauses_missing', n: 4 }, { code: 'not_personally_signed' }]);
  const complete = m.recordWarnings({ kind: 'employer_contract', data: { clauses, homeCare: true, personallySigned: true } });
  assert.deepEqual(complete, []);
});

test('外國人服務契約（第 21 條）：缺譯本與親自簽名會提醒', () => {
  const { value } = m.normalizeRecordInput({ kind: 'worker_contract', ...base, data: { items: { services: true }, homeCare: true, translationLanguage: ' Tagalog ' } });
  assert.equal(value.data.translationLanguage, 'Tagalog');
  assert.deepEqual(m.recordWarnings({ kind: 'worker_contract', data: value.data }), [{ code: 'items_missing', n: 2 }, { code: 'not_personally_signed' }, { code: 'no_translation' }]);
  assert.deepEqual(m.recordWarnings({ kind: 'worker_contract', data: { items: { services: true, fees: true, payment_refund: true }, translationProvided: true } }), []);
});

test('收據（第 4 條）：金額、編號、付款人，以及介紹費不得早於聘僱契約生效', () => {
  const receipt = data => m.normalizeRecordInput({ kind: 'receipt', ...base, data });
  assert.equal(receipt({ payer: 'x', amount: 1, receiptNo: 'A' }).error, 'payer_invalid');
  assert.equal(receipt({ payer: 'employer', amount: 0, receiptNo: 'A' }).error, 'amount_invalid');
  assert.equal(receipt({ payer: 'employer', amount: '1.5', receiptNo: 'A' }).error, 'amount_invalid');
  assert.equal(receipt({ payer: 'employer', amount: 100, receiptNo: ' ' }).error, 'receipt_no_required');
  assert.equal(receipt({ payer: 'employer', amount: 100, receiptNo: 'A', item: 'zzz' }).error, 'item_invalid');
  assert.equal(receipt({ payer: 'employer', amount: 100, receiptNo: 'A', item: 'intro_fee' }).error, 'intro_fee_before_contract');
  assert.equal(receipt({ payer: 'employer', amount: 100, receiptNo: 'A', item: 'intro_fee', contractEffectiveOn: '2026-12-04' }).error, 'intro_fee_before_contract');
  const ok = receipt({ payer: 'worker', amount: '12,000', receiptNo: ' R-1 ', item: 'intro_fee', contractEffectiveOn: '2026-12-03' }).value;
  assert.equal(ok.data.amount, 12000);
  assert.equal(ok.data.receiptNo, 'R-1');
  assert.equal(ok.data.refundWindowEndsOn, '2027-01-12');
  assert.equal(receipt({ payer: 'employer', amount: 500, receiptNo: 'A', item: 'service_fee' }).value.data.refundWindowEndsOn, null);
  assert.equal(m.normalizeRecordInput({ kind: 'receipt', recordDate: base.recordDate, workerId: 9, data: { payer: 'employer', amount: 1, receiptNo: 'A' } }).error, 'subject_required');
});

test('曠職／行蹤不明：日期順序、入國第幾日分類、3 日未通報提醒、近兩年摘要', () => {
  const report = (recordDate, data) => m.normalizeRecordInput({ kind: 'absence_report', recordDate, workerId: 9, data });
  assert.equal(report('2026-12-01', { reportKind: 'x' }).error, 'absence_kind_invalid');
  assert.equal(report('2026-12-01', { reportKind: 'absent_3_days', entryOn: '2026-12-02' }).error, 'bad_date');
  assert.equal(report('2026-12-01', { reportKind: 'absent_3_days', reportedOn: '2026-11-30' }).error, 'bad_date');
  const parsed = report('2026-02-10', { reportKind: 'whereabouts_unknown', entryOn: '2026-01-01', reportNo: ' N1 ' }).value;
  assert.deepEqual(parsed.data.entryWindow, { day: 41, window: 'day_31_90' });
  assert.equal(parsed.data.reportNo, 'N1');
  const today = new Date('2026-12-03T00:00:00Z');
  assert.deepEqual(m.recordWarnings({ kind: 'absence_report', record_date: '2026-11-30', data: {} }, today), [{ code: 'absence_unreported' }]);
  assert.deepEqual(m.recordWarnings({ kind: 'absence_report', record_date: '2026-12-02', data: {} }, today), []);
  assert.deepEqual(m.recordWarnings({ kind: 'absence_report', record_date: '2026-11-30', data: { reportedOn: '2026-12-01' } }, today), []);
  assert.deepEqual(m.recordWarnings({ kind: 'absence_report', record_date: '2026-11-30', voided_at: '2026-12-02', data: {} }, today), []);
  const rows = [
    { kind: 'absence_report', record_date: '2026-02-10', data: { reportKind: 'whereabouts_unknown', entryWindow: { window: 'day_31_90' } } },
    { kind: 'absence_report', record_date: '2026-03-10', data: { reportKind: 'whereabouts_unknown', entryWindow: { window: 'within_30' } } },
    { kind: 'absence_report', record_date: '2026-03-11', data: { reportKind: 'whereabouts_unknown' } },
    { kind: 'absence_report', record_date: '2026-03-12', data: { reportKind: 'absent_3_days' } },
    { kind: 'absence_report', record_date: '2020-03-12', data: { reportKind: 'whereabouts_unknown' } },
    { kind: 'absence_report', record_date: '2026-03-13', voided_at: 'x', data: { reportKind: 'whereabouts_unknown' } },
  ];
  assert.deepEqual(m.absenceSummary(rows, today), { within_30: 1, day_31_90: 1, after_90: 0, unknown: 1, total: 3 });
});

test('招募許可文件：日期順序、招募期間、缺件與專業人員簽名提醒', () => {
  const pack = data => m.normalizeRecordInput({ kind: 'recruitment_pack', recordDate: '2026-11-01', jobOrderId: 7, data });
  assert.equal(pack({ adStartOn: '2026-11-05', adEndOn: '2026-11-03' }).error, 'bad_date');
  const { value } = pack({ adStartOn: '2026-11-02', adEndOn: '2026-11-04', items: { application: true, job_certificate: true }, professionalName: ' 陳 ' });
  assert.equal(value.data.recruitmentEndsOn, '2026-11-18');
  assert.equal(value.data.professionalName, '陳');
  assert.deepEqual(m.recordWarnings({ kind: 'recruitment_pack', data: value.data }), [{ code: 'items_missing', n: 4 }]);
  assert.deepEqual(m.recordWarnings({ kind: 'recruitment_pack', data: { items: {} } }), [{ code: 'items_missing', n: 6 }, { code: 'no_professional' }]);
  assert.equal(pack({}).value.data.recruitmentEndsOn, null);
});

test('權限：只有該台灣仲介成員與系統管理者；作廢與刪除要管理者', () => {
  const tw = { role: 'agency', agency_type: 'taiwan', agency_id: 3 };
  assert.equal(m.canViewAgencyRecords(tw, 3), true);
  assert.equal(m.canViewAgencyRecords(tw, 4), false);
  assert.equal(m.canViewAgencyRecords({ ...tw, agency_type: 'philippines' }, 3), false);
  assert.equal(m.canViewAgencyRecords({ role: 'employer' }, 3), false);
  assert.equal(m.canViewAgencyRecords({ role: 'admin' }, 3), true);
  assert.equal(m.canViewAgencyRecords(null, 3), false);
  assert.equal(m.canManageAgencyRecords(tw, 3), false);
  assert.equal(m.canManageAgencyRecords({ ...tw, is_agency_admin: true }, 3), true);
  assert.equal(m.canManageAgencyRecords({ role: 'admin' }, 3), true);
  assert.equal(m.resolveRecordsAgencyId(tw, 99), 3);
  assert.equal(m.resolveRecordsAgencyId({ role: 'admin' }, '8'), 8);
  assert.equal(m.resolveRecordsAgencyId({ role: 'admin' }, ''), null);
});

test('resolveRecordSubjects：雇主、工作者、需求單必須屬於這個台灣仲介', async () => {
  const db = answers => ({ async query(sql) { const hit = answers.find(([pattern]) => pattern.test(sql)); return { rows: hit ? hit[1] : [] }; } });
  const ok = await m.resolveRecordSubjects(db([[/FROM hr_employers WHERE/, [{ name: '甲雇主' }]], [/FROM hr_workers w/, [{ name: 'Maria' }]], [/FROM hr_job_orders o/, [{ id: 7, name: '甲雇主' }]]]), 3, { employerId: 4, workerId: 9, jobOrderId: 7 });
  assert.equal(ok.label, '甲雇主（需求 #7） · 甲雇主 · Maria');
  assert.equal((await m.resolveRecordSubjects(db([]), 3, { employerId: 4 })).error, 'ref_not_allowed');
  assert.equal((await m.resolveRecordSubjects(db([]), 3, { workerId: 9 })).error, 'ref_not_allowed');
  assert.equal((await m.resolveRecordSubjects(db([]), 3, { caseId: 2 })).error, 'ref_not_allowed');
  assert.equal((await m.resolveRecordSubjects(db([]), 3, { jobOrderId: 7 })).error, 'ref_not_allowed');
  assert.equal((await m.resolveRecordSubjects(db([[/FROM hr_cases c JOIN/, [{ case_number: 'C-1' }]]]), 3, { caseId: 2 })).label, 'C-1');
});

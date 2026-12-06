import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingDaysIso, buildPostArrivalReminders, POST_ARRIVAL_KINDS, POST_ARRIVAL_LABELS, POST_ARRIVAL_EN, postArrivalMessage } from '../src/lib/hr-post-arrival.js';
import { normalizeRecordInput, selfCheck } from '../src/lib/hr-agency-records.js';
import { canUseFollowups, normalizeFollowup, quarterRange, quarterlyCsv } from '../src/lib/hr-welfare-followups.js';

const byKind = list => Object.fromEntries(list.map(item => [item.kind, item]));

test('arrival deadlines: 3 days, 3 working days, 15 days, 30 days', () => {
  const got = byKind(buildPostArrivalReminders({ steps: { actual_entry: '2026-12-04' } }, '2026-12-04'));
  assert.equal(got.entry_notification.dueOn, '2026-12-07');
  assert.equal(got.entry_health.dueOn, '2026-12-09'); // Friday + 3 working days
  assert.equal(got.permit_apply.dueOn, '2026-12-19');
  assert.equal(got.arc_apply.dueOn, '2027-01-03');
  assert.equal(addWorkingDaysIso('2026-12-07', 3), '2026-12-10');
});

test('done items and very old items are not reminded', () => {
  const done = { actual_entry: '2026-12-01', entry_notification: '2026-12-02', permit_apply: '2026-12-03', arc: '2026-12-03' };
  assert.deepEqual(buildPostArrivalReminders({ steps: done, medicalStatus: 'passed' }, '2026-12-04'), []);
  assert.deepEqual(buildPostArrivalReminders({ steps: { actual_entry: '2025-01-01' } }, '2026-12-04'), []);
});

test('periodic health counts from work start date, window of 30 days either side', () => {
  const steps = { work_start: '2026-01-10' };
  assert.deepEqual(buildPostArrivalReminders({ steps }, '2026-06-09'), []);
  const [first] = buildPostArrivalReminders({ steps }, '2026-06-10');
  assert.deepEqual([first.kind, first.dueOn, first.overdue], ['health_6', '2026-08-09', false]);
  assert.deepEqual(buildPostArrivalReminders({ steps: { ...steps, health_6: '2026-07-01' } }, '2026-07-02'), []);
});

test('ARC and passport expiry, labels, English and messages', () => {
  const got = byKind(buildPostArrivalReminders({ steps: { arc_expiry: '2027-03-01', passport_expiry: '2027-05-01' } }, '2026-12-04'));
  assert.deepEqual(Object.keys(got).sort(), ['arc_expiry', 'passport_expiry']);
  for (const kind of POST_ARRIVAL_KINDS) {
    for (const phase of ['upcoming', 'overdue']) assert.ok(POST_ARRIVAL_EN[POST_ARRIVAL_LABELS[kind][phase]], `${kind} ${phase} needs English`);
    for (const lang of ['zh', 'en', 'tl']) assert.doesNotMatch(postArrivalMessage(lang, { workerName: 'A', kind, dueOn: '2026-12-04', daysLeft: 1, overdue: false }), /undefined/);
  }
});

const fee = (amount, extra = {}) => normalizeRecordInput({ kind: 'receipt', recordDate: '2026-12-04', workerId: 1, data: { payer: 'worker', item: 'service_fee', receiptNo: 'R1', amount, entryOn: '2026-01-01', serviceFrom: '2026-12-01', months: 1, ...extra } });

test('worker service fee: cap by year, no prepayment, required period', () => {
  assert.equal(fee(1800).value.data.cap, 1800);
  assert.equal(fee(1801).error, 'fee_over_cap');
  assert.equal(fee(1701, { entryOn: '2025-01-01' }).error, 'fee_over_cap');
  assert.equal(fee(1501, { entryOn: '2024-01-01' }).error, 'fee_over_cap');
  assert.equal(fee(1501, { returningSameEmployer: true }).error, 'fee_over_cap');
  assert.equal(fee(3600, { months: 2 }).error, 'fee_prepaid');
  assert.equal(fee(5400, { serviceFrom: '2026-10-01', months: 3 }).value.data.cap, 5400);
  assert.equal(fee(100, { serviceFrom: '' }).error, 'fee_period_required');
  assert.equal(fee(100, { serviceFrom: '2025-12-01' }).error, 'fee_before_entry');
});

test('self-check lists gaps and ignores voided records', () => {
  const result = selfCheck({
    employers: [{ id: 1, name: 'E1' }, { id: 2, name: 'No cases' }],
    cases: [{ employer_id: 1, worker_id: 7, worker_name: 'W' }],
    records: [{ id: 1, kind: 'employer_contract', employer_id: 1, voided_at: '2026-01-01', data: {} }],
  });
  assert.deepEqual(result, { employersWithoutContract: ['E1'], workersWithoutContract: ['W'], workersWithoutReceipt: ['W'], incompleteRecords: [] });
});

test('follow-ups: only Philippine agency members, validation, quarterly CSV', () => {
  assert.equal(canUseFollowups({ role: 'agency', agency_type: 'philippines', agency_id: 3 }), true);
  assert.equal(canUseFollowups({ role: 'agency', agency_type: 'taiwan', agency_id: 3 }), false);
  const input = { workerId: 1, contactDate: '2026-12-01', contactType: 'call', status: 'ok', note: 'x' };
  assert.ok(normalizeFollowup(input, '2026-12-04').value);
  assert.equal(normalizeFollowup({ ...input, contactDate: '2026-12-05' }, '2026-12-04').error, 'bad_date');
  assert.equal(normalizeFollowup({ ...input, contactDate: '2026-13-01' }, '2026-12-04').error, 'bad_date');
  assert.deepEqual(quarterRange('2026-Q4'), { start: '2026-10-01', end: '2027-01-01' });
  const csv = quarterlyCsv({ quarter: '2026-Q4', workers: [{ id: 1, name: '=A', arrived_on: '2026-01-01' }, { id: 2, name: 'B', arrived_on: '2026-02-01' }, { id: 3, name: 'C', arrived_on: null }],
    rows: [{ worker_id: 1, contact_date: '2026-11-01', contact_type: 'call', status: 'ok', note: 'a "b"' }] });
  assert.match(csv, /"'=A"/);
  assert.match(csv, /"a ""b"""/);
  assert.match(csv, /"B".*NO CONTACT RECORDED/);
  assert.doesNotMatch(csv, /"C"/);
});

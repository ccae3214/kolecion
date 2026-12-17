import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CASE_FEE_DEFAULT_AMOUNT } from '../src/lib/hr-case-fees.js';
import { buildExpiryReminders, medicalRecheckDueOn, medicalRecheckNeeded, taipeiToday } from '../src/lib/hr-expiry-reminders.js';

const read = path => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

test('體檢有效期三個月：有過期日就用過期日，否則由體檢日加三個月', () => {
  assert.equal(medicalRecheckDueOn({ medicalExpiryOn: '2026-06-15', medicalOn: '2026-03-15' }), '2026-06-15');
  assert.equal(medicalRecheckDueOn({ medicalOn: '2026-03-15' }), '2026-06-15');
  assert.equal(medicalRecheckDueOn({ medicalOn: '2026-05-31' }), '2026-08-31');
  assert.equal(medicalRecheckDueOn({}), null);
});

test('入境後結果滿三個月才需排複檢；已在複檢／未通過不再重複提醒', () => {
  const today = '2026-06-16';
  const base = { medicalOn: '2026-03-16', arrived: true, medicalStatus: 'passed' };
  assert.equal(medicalRecheckNeeded(base, today), true);
  assert.equal(medicalRecheckNeeded({ ...base, medicalStatus: 'retest' }, today), false);
  assert.equal(medicalRecheckNeeded({ ...base, medicalStatus: 'failed' }, today), false);
  assert.equal(medicalRecheckNeeded({ ...base, arrived: false }, today), false);
  assert.equal(medicalRecheckNeeded({ ...base, medicalOn: '2026-04-01' }, today), false);
  assert.equal(medicalRecheckNeeded({ medicalExpiryOn: '2026-07-01', arrived: true, medicalStatus: 'passed' }, today), false);
  const reminders = buildExpiryReminders({ ...base }, today);
  assert.deepEqual(reminders.map(item => item.kind), ['medical_recheck']);
  assert.equal(reminders[0].overdue, true);
  assert.deepEqual(buildExpiryReminders({ ...base, arrived: false, medicalExpiryOn: '2026-06-20' }, today).map(item => item.kind), ['medical']);
  assert.deepEqual(buildExpiryReminders({ ...base, medicalStatus: 'retest' }, today), []);
});

test('複檢費 2000 PHP，且排複檢與收費入口已接上', () => {
  assert.equal(CASE_FEE_DEFAULT_AMOUNT.medical_recheck, 2000);
  const workflow = read('../src/components/HrWorkflowProgress.jsx');
  assert.match(workflow, /medicalRecheckNeeded/);
  assert.match(workflow, /status: 'retest'/);
  assert.match(workflow, /₱2,000/);
  const fees = read('../src/components/HrCaseFees.jsx');
  assert.match(fees, /medicalStatus === 'retest'/);
  assert.match(fees, /feeType: 'medical_recheck'/);
  const store = read('../src/lib/hr-expiry-reminders-store.js');
  assert.match(store, /'medical_recheck'/);
  assert.match(store, /medical_on/);
  const date = taipeiToday(new Date('2026-06-16T00:00:00Z'));
  assert.equal(typeof date, 'string');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { canCancelOrder, canWithdrawCandidate, isEmployerWithdrawn, EMPLOYER_WITHDRAWAL_MARKER } from '../src/lib/hr-order-retract.js';
import { recommendationStatus } from '../src/lib/hr-candidate-withdrawal.js';
import { describeEmployerOperation, isEmployerRelatedType } from '../src/lib/hr-employer-log-core.js';
import { translateChatSystemPattern } from '../src/lib/hr-translations-chat.js';
import { pickActorPrefix } from '../src/lib/hr-order-assist.js';

test('進行中且沒有錄用的需求單才能取消', () => {
  const order = { id: 3, status: 'open' };
  assert.ok(canCancelOrder(order, [{ job_order_id: 3, status: 'proposed' }]));
  assert.ok(canCancelOrder(order, [{ job_order_id: 4, status: 'passed', case_id: 9 }]), '別張需求單的錄用不影響');
  assert.ok(!canCancelOrder(order, [{ job_order_id: 3, status: 'passed', case_id: 9 }]));
  assert.ok(!canCancelOrder(order, [{ job_order_id: 3, status: 'scheduled', case_id: 9 }]));
  assert.ok(!canCancelOrder({ id: 3, status: 'cancelled' }, []));
  assert.ok(!canCancelOrder({ id: 3, status: 'filled' }, []));
});

test('只能撤回待面試或已安排面試、還沒有案件的人選', () => {
  assert.ok(canWithdrawCandidate({ status: 'proposed' }));
  assert.ok(canWithdrawCandidate({ status: 'scheduled' }));
  assert.ok(!canWithdrawCandidate({ status: 'passed' }));
  assert.ok(!canWithdrawCandidate({ status: 'rejected' }));
  assert.ok(!canWithdrawCandidate({ status: 'scheduled', case_id: 5 }));
});

test('雇主撤回的人選顯示「雇主已撤回」，不是「未錄用」', () => {
  const withdrawn = { status: 'rejected', notes: `由雇主直接挑選${EMPLOYER_WITHDRAWAL_MARKER}2026-12-11` };
  assert.ok(isEmployerWithdrawn(withdrawn));
  assert.equal(recommendationStatus(withdrawn), '雇主已撤回');
  assert.equal(recommendationStatus({ status: 'rejected', notes: '' }), '未錄用');
  assert.ok(!isEmployerWithdrawn({ status: 'proposed', notes: EMPLOYER_WITHDRAWAL_MARKER }));
});

test('雇主活動紀錄：取消與撤回會被記錄，代雇主時註明', () => {
  assert.ok(isEmployerRelatedType('job-order-employer-cancel') && isEmployerRelatedType('job-order-employer-withdraw'));
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'job-order-employer-cancel' }).zh, '取消了需求單');
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'job-order-employer-cancel', onBehalf: true }).zh, '代雇主取消了需求單');
  const withdraw = describeEmployerOperation({ method: 'PATCH', type: 'job-order-employer-withdraw', name: 'Ana', onBehalf: true });
  assert.equal(withdraw.action, 'withdraw');
  assert.equal(withdraw.en, 'Withdrew candidate "Ana" on the employer\'s behalf');
});

test('聊天室通知的英文翻譯', () => {
  const cancelled = '雇主 高高 已取消需求單 #3（家庭看護）。';
  assert.match(translateChatSystemPattern(cancelled), /^Employer 高高 cancelled job order #3/);
  assert.match(translateChatSystemPattern(pickActorPrefix('agency') + cancelled), /^The Taiwan agency, on behalf of employer 高高, cancelled job order #3/);
  assert.match(translateChatSystemPattern('雇主 高高 已撤回需求單 #3 的人選 Ana。'), /^Employer 高高 withdrew candidate Ana from job order #3\.$/);
});

test('撤回後可以再挑同一個人：挑選流程、可挑選清單與雇主畫面都排除「已撤回」的人選', async () => {
  const { readFileSync } = await import('node:fs');
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/app/api/hr/_post/job-orders.js'), /isEmployerWithdrawn\(previous\.rows\[0\]\)/);
  assert.match(read('src/app/api/hr/order-assist/route.js'), /NOT \(jc\.status='rejected' AND jc\.notes LIKE '%\[employer-withdrawal\]%'\)/);
  assert.match(read('src/components/HrMemberPortal.jsx'), /!isEmployerWithdrawn\(candidate\)\)\.map\(candidate=>Number\(candidate\.worker_id\)\)/);
});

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

test('雇主操作紀錄：取消與撤回會被記錄，代雇主時註明', () => {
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

test('撤回後可以再挑／再指定同一個人：雇主撤回與仲介撤回指定的人選，挑選流程、可挑選清單與雇主畫面都視為「可再挑」', async () => {
  const { readFileSync } = await import('node:fs');
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const jobOrders = read('src/app/api/hr/_post/job-orders.js');
  assert.match(jobOrders, /isEmployerWithdrawn\(previous\.rows\[0\]\)\|\|isWithdrawnRecommendation\(previous\.rows\[0\]\)/);
  assert.match(read('src/app/api/hr/order-assist/route.js'), /NOT \(jc\.status='rejected' AND \(jc\.notes LIKE '%\[employer-withdrawal\]%' OR jc\.notes LIKE '%\[agency-withdrawal\]%'\)\)/);
  assert.match(read('src/components/HrMemberPortal.jsx'), /!isEmployerWithdrawn\(candidate\)&&!isWithdrawnRecommendation\(candidate\)\)\.map\(candidate=>Number\(candidate\.worker_id\)\)/);
  // 菲律賓仲介撤回指定後，可以再指定同一位工作者（只限自己撤回的，不能蓋掉雇主的撤回）。
  const recommendStore = read('src/lib/hr-recommend-candidate-store.js');
  assert.match(recommendStore, /position\(\$6 IN COALESCE\(hr_job_order_candidates\.notes,''\)\)>0/);
  assert.match(recommendStore, /status='proposed',interview_at=NULL,proposed_by=CASE WHEN hr_job_order_candidates\.status='rejected'/);
});


test('管理者取消需求單：已入境才連動結案，未入境維持已錄用（保留資料）', async () => {
  const { closeCasesForCancelledOrder } = await import('../src/lib/hr-order-retract.js');
  const calls = [];
  const client = { query: async (sql, params) => { calls.push([sql, params]); return { rows: calls.length === 1 ? [{ id: 7 }] : [] }; } };
  const closed = await closeCasesForCancelledOrder(client, 42);
  assert.deepEqual(closed, [7]);
  // 第一句只結案已確定入境（actual_entry 已登錄）的案件
  assert.match(calls[0][0], /UPDATE hr_cases SET status='closed'/);
  assert.match(calls[0][0], /actual_entry/);
  assert.match(calls[0][0], /oa\.job_order_id=\$1/);
  assert.equal(calls[0][1][0], 42);
  assert.match(calls[0][1][1], /工作者已入境台灣，案件自動結案/);
  // 第二句未入境不改狀態，只標示需求單已取消、維持已錄用
  assert.doesNotMatch(calls[1][0], /SET status='closed'/);
  assert.match(calls[1][0], /NOT \(EXISTS/);
  assert.match(calls[1][1][1], /工作者尚未入境，案件維持已錄用/);
});

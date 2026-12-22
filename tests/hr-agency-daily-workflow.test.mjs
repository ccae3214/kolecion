import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { stalledItems, STALL_DAYS } from '../src/lib/hr-agency-stalled.js';
import { employerOverview, overviewList } from '../src/lib/hr-employer-overview.js';
import { serializeShortlist, restoreShortlist, SHORTLIST_TTL_MS } from '../src/lib/hr-employer-shortlist.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const NOW = Date.parse('2026-12-10T00:00:00Z');
const daysAgo = n => new Date(NOW - n * 86400000).toISOString();

test('初選暫存：只存編號與決定，超過 7 天或壞資料就丟掉', () => {
  const raw = serializeShortlist([{ id: '5', decision: 'keep', name: '不該被存' }, { id: '6', decision: 'skip' }, { id: 7, decision: 'keep' }, { id: '8', decision: 'x' }], NOW);
  assert.ok(!raw.includes('不該被存'));
  assert.deepEqual(restoreShortlist(raw, NOW + 1000), [{ id: '5', decision: 'keep' }, { id: '6', decision: 'skip' }]);
  assert.deepEqual(restoreShortlist(raw, NOW + SHORTLIST_TTL_MS + 1), []);
  assert.deepEqual(restoreShortlist('not json', NOW), []);
  assert.deepEqual(restoreShortlist(JSON.stringify({ savedAt: NOW, history: [{ id: '1', decision: 'keep' }, { id: '1', decision: 'skip' }] }), NOW), [{ id: '1', decision: 'keep' }]);
  assert.equal(serializeShortlist([], NOW), null);
});

const orders = [
  { id: 1, employer_id: 10, employer_name: '王家', job_type: '家庭看護', headcount: 1, status: 'open', created_at: daysAgo(9), updated_at: daysAgo(9) },
  { id: 2, employer_id: 11, employer_name: '李家', job_type: '家庭看護', headcount: 1, status: 'open', created_at: daysAgo(1), updated_at: daysAgo(1) },
  { id: 3, employer_id: 10, employer_name: '王家', job_type: '工廠', headcount: 1, status: 'cancelled', created_at: daysAgo(30), updated_at: daysAgo(30) },
];
const cases = [
  { id: 50, case_number: 'C-50', employer_id: 10, employer_name: '王家', worker_name: 'Maria', status: 'open', created_at: daysAgo(20), updated_at: daysAgo(20) },
  { id: 51, case_number: 'C-51', employer_id: 11, employer_name: '李家', worker_name: 'Ana', status: 'on_hold', created_at: daysAgo(20), updated_at: daysAgo(20) },
];
const steps = [{ case_id: 50, step_key: 'match_date', completed_on: daysAgo(6).slice(0, 10), updated_at: daysAgo(6) }];

test('卡關案件：超過門檻的進行中需求與案件，停留最久的排最前面；取消與暫停不列入', () => {
  const items = stalledItems({ orders, cases, steps, agencyType: 'taiwan', now: NOW });
  assert.deepEqual(items.map(item => `${item.kind}-${item.id}`), ['order-1', 'case-50']);
  assert.equal(items[0].days, 9);
  assert.equal(items[1].days, 6);
  assert.equal(items[1].stateId, 'match_done');
  assert.ok(items[0].actions.length > 0);
  assert.equal(STALL_DAYS, 3);
});

test('卡關案件：最近有人選動靜的需求單不算卡關', () => {
  const candidates = [{ job_order_id: 1, route_id: 1, status: 'proposed', updated_at: daysAgo(1) }];
  assert.deepEqual(stalledItems({ orders: [orders[0]], candidates, agencyType: 'taiwan', now: NOW }), []);
});

test('卡關案件：不是台灣／菲律賓仲介時不回傳任何東西', () => {
  assert.deepEqual(stalledItems({ orders, cases, steps, agencyType: null, now: NOW }), []);
});

test('雇主案件總覽：依雇主整理需求、案件與訂金，卡關多的排前面', () => {
  const candidates = [{ job_order_id: 2, route_id: 9, status: 'passed', worker_name: 'Ana', deposit_amount: '30000', updated_at: daysAgo(1) }, { job_order_id: 1, route_id: 8, status: 'passed', worker_name: 'Maria', deposit_amount: null, updated_at: daysAgo(1) }];
  const context = { orders, cases, steps, candidates, agencyType: 'taiwan', now: NOW };
  const wang = employerOverview({ id: 10, name: '王家' }, context);
  assert.equal(wang.orders.length, 2);
  assert.equal(wang.cases.length, 1);
  assert.equal(wang.openOrders, 0, '已錄用額滿與已取消不算進行中需求');
  assert.equal(wang.cases[0].done, 1);
  assert.deepEqual(wang.deposits.map(row => row.amount), [null]);
  const li = employerOverview({ id: 11, name: '李家' }, context);
  assert.deepEqual(li.deposits.map(row => row.amount), [30000]);
  assert.equal(overviewList([{ id: 11, name: '李家' }, { id: 10, name: '王家' }], context)[0].employer.name, '王家');
});

test('雇主案件總覽：沒有訂金欄位（非台灣仲介）就不產生訂金資料', () => {
  const candidates = [{ job_order_id: 2, route_id: 9, status: 'passed', worker_name: 'Ana' }];
  assert.deepEqual(employerOverview({ id: 11 }, { orders, candidates, agencyType: 'taiwan', now: NOW }).deposits, []);
});

test('畫面：停滯案件併入工作起點「今天要處理」清單，雇主案件總覽放在雇主資料，初選暫存已接上', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.ok(portal.includes('<HrAgencyWorkspaceTabs mode="member"'));
  assert.ok(tabs.includes('<HrAgencyToday'));
  assert.ok(portal.includes("<HrEmployerOverview data={data}"));
  const shortlist = await read('../src/components/HrEmployerShortlist.jsx');
  assert.ok(shortlist.includes('restoreShortlist') && shortlist.includes('serializeShortlist'));
  assert.ok(!shortlist.includes('離開或重新整理後會清空'));
  for (const file of ['../src/components/HrAgencyToday.jsx', '../src/components/HrEmployerOverview.jsx']) {
    const source = await read(file);
    assert.ok(/zh:\s*\{/.test(source) && /en:\s*\{/.test(source), `${file} 要有中英文`);
  }
});

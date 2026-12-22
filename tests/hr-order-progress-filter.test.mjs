import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { ORDER_PROGRESS_FILTERS, orderProgressGroup, orderProgressCounts, filterOrdersByProgress, isActiveMatchingOrder } from '../src/lib/hr-workflow.js';
import { ORDER_FILTER_EN } from '../src/lib/hr-translations-order-filter.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 一張需求單走完各進度：建立 → 挑選／指定 → 面試 → 錄用（額滿）；另有已取消。
// 台灣仲介分派不再是獨立進度（單 2 有分派但仍停在「需求建立」）。
const orders = [
  { id: 1, status: 'open', headcount: 1 },
  { id: 2, status: 'open', headcount: 1 },
  { id: 3, status: 'open', headcount: 1 },
  { id: 4, status: 'open', headcount: 1 },
  { id: 5, status: 'filled', headcount: 1 },
  { id: 6, status: 'cancelled', headcount: 1 },
];
const assignments = [2, 3, 4, 5].map(id => ({ id: id * 10, job_order_id: id }));
const routes = [{ id: 301, order_agency_id: 30, job_order_id: 3 }];
const candidates = [
  { id: 1, job_order_id: 4, status: 'scheduled' },
  { id: 2, job_order_id: 5, status: 'passed' },
];

test('每張需求單依目前進度分到對應的篩選組', () => {
  const group = id => orderProgressGroup(orders.find(order => order.id === id), assignments, routes, candidates);
  assert.equal(group(1), 'created');
  assert.equal(group(2), 'created');
  assert.equal(group(3), 'candidates');
  assert.equal(group(4), 'interview');
  assert.equal(group(5), 'hired');
  assert.equal(group(6), 'cancelled');
});

test('已取消的需求單即使有人選也只算在「已取消」', () => {
  const cancelled = { id: 9, status: 'cancelled', headcount: 1 };
  const people = [{ id: 9, job_order_id: 9, status: 'passed' }];
  assert.equal(orderProgressGroup(cancelled, [], [], people), 'cancelled');
});

test('各篩選組的數量加總等於全部，進行中只算還在配對中的單', () => {
  const counts = orderProgressCounts(orders, assignments, routes, candidates);
  assert.deepEqual(counts, { all: 6, active: 4, created: 2, candidates: 1, interview: 1, hired: 1, cancelled: 1 });
  const sum = ORDER_PROGRESS_FILTERS.filter(([key]) => !['all', 'active'].includes(key)).reduce((total, [key]) => total + counts[key], 0);
  assert.equal(sum, counts.all);
  assert.equal(counts.active, counts.created + counts.candidates + counts.interview);
});

test('篩選：全部回傳原清單，其餘只回傳該進度的需求單', () => {
  assert.equal(filterOrdersByProgress(orders, 'all', assignments, routes, candidates), orders);
  assert.deepEqual(filterOrdersByProgress(orders, 'interview', assignments, routes, candidates).map(order => order.id), [4]);
  assert.deepEqual(filterOrdersByProgress(orders, 'cancelled', assignments, routes, candidates).map(order => order.id), [6]);
  assert.deepEqual(filterOrdersByProgress(orders, 'hired', assignments, routes, candidates).map(order => order.id), [5]);
  // 預設（進行中）不列已取消與已錄用額滿。
  assert.deepEqual(filterOrdersByProgress(orders, 'active', assignments, routes, candidates).map(order => order.id), [1, 2, 3, 4]);
  assert.deepEqual(filterOrdersByProgress(orders, undefined, assignments, routes, candidates).map(order => order.id), [1, 2, 3, 4]);
  assert.deepEqual(filterOrdersByProgress([], 'hired'), []);
});

test('選項依序為：進行中（預設）、四個進度、已取消、全部，且 key 不重複', () => {
  const keys = ORDER_PROGRESS_FILTERS.map(([key]) => key);
  assert.deepEqual(keys, ['active', 'created', 'candidates', 'interview', 'hired', 'cancelled', 'all']);
  assert.equal(new Set(keys).size, keys.length);
});

test('雇主需求單列表有進度篩選列，並用篩選後的清單渲染', async () => {
  const source = await read('../src/components/HrMemberPortal.jsx');
  // 第三輪第 12 項：進度篩選存 sessionStorage，重新整理保留。
  assert.ok(source.includes("useListMemoryState('member-employer-orders-progress-v2','active')"));
  assert.ok(source.includes('aria-label="需求單進度篩選"'));
  assert.ok(source.includes('filterOrdersByProgress(data.jobOrders,orderProgressFilter,data.orderAgencies,data.orderRoutes,data.orderCandidates).filter(order=>{')); // 之後再套搜尋關鍵字才 map
  assert.ok(source.includes('目前沒有符合的需求單。'));
  assert.ok(source.includes('顯示全部需求單'));
});

test('新增的中文介面文字都有英文與菲律賓語翻譯', async () => {
  const tl = await read('../src/data/tl-dictionary.js');
  for (const [zh, en] of Object.entries(ORDER_FILTER_EN)) {
    assert.ok(en && en !== zh, `缺少英文翻譯：${zh}`);
    assert.ok(tl.includes(`"${en}":`), `缺少菲律賓語翻譯：${en}`);
  }
  const translations = await read('../src/lib/hr-translations.jsx');
  assert.ok(translations.includes('ORDER_FILTER_EN[trimmed]'), '翻譯字典未串接');
});

// 雇主只能在面試確認之前挑選人選。
import { orderAllowsPicking, ORDER_PICK_CLOSED_MESSAGE } from '../src/lib/hr-workflow.js';

test('進度 3（面試確認）以後、額滿、取消的需求單不能再挑選人選', () => {
  const allows = id => orderAllowsPicking(orders.find(order => order.id === id), assignments, routes, candidates);
  assert.equal(allows(1), true); // 需求建立後就能挑
  assert.equal(allows(2), true);
  assert.equal(allows(3), true);
  assert.equal(allows(4), false); // 已安排面試
  assert.equal(allows(5), false);
  assert.equal(allows(6), false);
});

test('需求 2 人以上：已有人選面試或錄用，只要還沒額滿就能繼續挑選；額滿或取消不行', () => {
  const four = { id: 20, status: 'open', headcount: 4 };
  const people = status => [{ id: 1, job_order_id: 20, status }];
  assert.equal(orderAllowsPicking(four, [], [], []), true);
  assert.equal(orderAllowsPicking(four, [], [], people('proposed')), true);
  assert.equal(orderAllowsPicking(four, [], [], people('scheduled')), true, '第 1 位安排面試後仍可挑其餘名額');
  assert.equal(orderAllowsPicking(four, [], [], people('passed')), true, '第 1 位錄用後仍可挑其餘名額');
  const hired = n => Array.from({ length: n }, (_, index) => ({ id: index + 1, job_order_id: 20, status: 'passed' }));
  assert.equal(orderAllowsPicking(four, [], [], hired(3)), true, '還差 1 位');
  assert.equal(orderAllowsPicking(four, [], [], hired(4)), false, '錄用滿 4 位');
  assert.equal(orderAllowsPicking({ ...four, status: 'filled' }, [], [], hired(4)), false);
  assert.equal(orderAllowsPicking({ ...four, status: 'cancelled' }, [], [], []), false);
  // 需求 1 人的規則不變：已安排面試或錄用就不能再挑。
  const one = { id: 21, status: 'open', headcount: 1 };
  assert.equal(orderAllowsPicking(one, [], [], [{ id: 2, job_order_id: 21, status: 'scheduled' }]), false);
  assert.equal(orderAllowsPicking(one, [], [], [{ id: 3, job_order_id: 21, status: 'proposed' }]), true);
});

test('伺服器：需求 2 人以上不因面試或錄用中的人選而拒絕挑選，需求 1 人仍拒絕', async () => {
  const api = await read('../src/app/api/hr/_post/job-orders.js');
  assert.ok(api.includes('o.id,o.job_type,o.status,o.headcount,'), '挑選時要讀需求人數');
  assert.ok(api.includes("if(advanced.rowCount&&Number(orderItem.headcount)<=1)"));
  assert.ok(api.includes("if(orderItem.status!=='open')"), '額滿或取消仍由狀態檢查擋下');
});

test('前端只在可挑選時顯示挑選區，伺服器也拒絕已進入面試的需求單', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes('const pickAllowed=orderAllowsPicking('));
  assert.ok(portal.includes('{pickAllowed?<div className="candidate-actions order-pick-entry"'), '挑選階段只顯示挑選按鈕');
  assert.ok(!portal.includes('{pickAllowed?<HrEmployerShortlist'), '挑選區不再內嵌在需求單卡片');
  assert.ok(!portal.includes("pickAllowed||order.status!=='open'"), '額滿／取消的需求單也不應顯示挑選區');
  assert.equal((portal.match(/import \{[^}]*orderAllowsPicking/g) || []).length, 1);
  assert.equal((portal.match(/orderAllowsPicking/g) || []).length, 3, 'import、需求單卡片與挑選區子頁各一次，不能重複宣告');
  const api = await read('../src/app/api/hr/_post/job-orders.js');
  assert.ok(api.includes("c.status IN ('scheduled','passed')"));
  assert.ok(api.includes(ORDER_PICK_CLOSED_MESSAGE));
  assert.ok(ORDER_FILTER_EN[ORDER_PICK_CLOSED_MESSAGE], '缺少英文翻譯');
});

test('雇主挑選只限所屬仲介已認證的菲律賓仲介工作者（前端清單與伺服器雙重把關）', async () => {
  const route = await read('../src/app/api/hr/route.js');
  assert.ok(route.includes('certifiedPhilippinesAgencyIds(pool, employerAgencyId)'));
  assert.ok(route.includes('certifiedPhilippinesAgencyIdSet.has(Number(item.id))') && route.includes('activePhilippinesAgencyIds.has(Number(item.agency_id))'));
  const api = await read('../src/app/api/hr/_post/job-orders.js');
  assert.ok(api.includes('isAgencyPairCertified(client,orderItem.agency_id,worker.rows[0].agency_id)'));
});

test('需求單上不再有「仲介分工」，也不再顯示等待仲介接單', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(!portal.includes('仲介分工') && !portal.includes('等待仲介機構接單') && !portal.includes("'仲介受理'"));
  assert.ok(portal.includes('請挑選工作者'));
});

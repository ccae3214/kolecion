import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN_ORDER_EN } from '../src/lib/hr-translations-admin-orders.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const jsx = read('../src/components/HrManagement.jsx');
const jobOrderList = jsx.slice(jsx.indexOf('function JobOrderList('), jsx.indexOf('function JobOrderMobileCard('));

test('媒合需求單有搜尋，桌面表格與手機卡片都吃過濾後的清單', () => {
  assert.match(jobOrderList, /<SearchBar value=\{search\} onChange=\{setSearch\} placeholder="搜尋需求單編號、雇主、工作類型、仲介或人選"\/>/);
  assert.match(jobOrderList, /<tbody>\{visibleOrders\.map\(/);
  assert.match(jobOrderList, /<div className=\{styles\.jobOrderMobileList\}>\{visibleOrders\.map\(/);
  assert.match(jobOrderList, /找不到符合的需求單/);
});

test('媒合需求單搜尋的中文提示與空狀態都有英文翻譯', () => {
  assert.equal(ADMIN_ORDER_EN['搜尋需求單編號、雇主、工作類型、仲介或人選'], 'Search order no., employer, job type, agency or candidate');
  assert.equal(ADMIN_ORDER_EN['找不到符合的需求單'], 'No matching job orders');
  assert.equal(ADMIN_ORDER_EN['請調整關鍵字或清除搜尋。'], 'Adjust the keyword or clear the search.');
});

for (const [name, path] of [['費用與請款', '../src/components/HrBilling.jsx'], ['在台工作者管理', '../src/components/HrPostArrival.jsx']]) {
  test(`${name}有搜尋，中英文文案都齊全`, () => {
    const source = read(path);
    const zh = source.slice(source.indexOf('  zh: {'), source.indexOf('  en: {'));
    const en = source.slice(source.indexOf('  en: {'), source.indexOf('const blank'));
    assert.match(zh, /search: '[^']+', clearSearch: '清除搜尋'/);
    assert.match(en, /search: '[^']+', clearSearch: 'Clear search'/);
    assert.match(source, /placeholder=\{t\.search\}/);
    assert.match(source, /const \[search, setSearch\] = useState\(''\)/);
  });
}

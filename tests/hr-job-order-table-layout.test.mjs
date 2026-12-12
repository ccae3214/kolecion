import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/HrManagement.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/HrManagement.module.css', import.meta.url), 'utf8');
const jobOrderList = jsx.slice(jsx.indexOf('function JobOrderList('), jsx.indexOf('function JobOrderMobileCard('));

test('媒合管理不再是表格最右邊的窄欄，而是每張需求單下方的全寬管理列', () => {
  assert.ok(!jobOrderList.includes('<th>媒合管理</th>'), '表頭不可再有「媒合管理」欄');
  assert.match(jobOrderList, /className=\{styles\.jobOrderManageRow\}/);
  assert.match(jobOrderList, /<td colSpan=\{8\}>/);
  assert.match(jobOrderList, /<OrderMatchingControls/);
  assert.match(jobOrderList, /<HrOrderAssist/);
  // 只有管理者、且需求單還在媒合階段才顯示管理列。
  assert.match(jobOrderList, /const manage=admin&&orderJourney\(order,oa,routeRows,people\)\.actionable/);
});

test('表格不再需要撐到 1520px，管理列固定在可視範圍內，且不套用「操作欄固定在右側」樣式', () => {
  assert.ok(!css.includes('min-width:1520px'));
  assert.match(css, /\.jobOrderWrap\{overflow:auto;container-type:inline-size\}/);
  assert.match(css, /\.jobOrderManage\{position:sticky;left:16px;[^}]*width:calc\(100cqw - 32px\)/);
  assert.match(css, /tr\.jobOrderManageRow>td:last-child\{position:static/);
});

test('桌面版第 5 欄不會多出「菲律賓仲介」標籤（那條規則只留在手機版 media query 內）', () => {
  const bare = css.split('\n').filter(line => line.startsWith(".jobOrderTable td:nth-child(5)::before"));
  assert.equal(bare.length, 0);
  assert.match(css, /@media\(max-width:720px\)\{\.jobOrderTable td:nth-child\(5\)::before\{content:'菲律賓仲介'\}\}/);
});

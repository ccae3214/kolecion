import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolveTcTab, tcGroupForTab, tcNavGroups } from '../src/lib/hr-training-center-nav.js';

// 第一性原則第二輪第 13 項：訓練中心 9→5 重排。
// 成員端主導航：今天／學習與成績／學員／聊天／班別／老師／操作紀錄，順序按頻率，手機底部列就是這個順序。
// 內容分頁 id 保留舊值當次層；舊跳轉經 resolveTcTab 對應到新分組次層。

const MEMBER_EXTRA = ['arrangement', 'chat'];

test('成員端導航 7 組，順序按頻率（今天、學習與成績、學員、聊天在前）', () => {
  const groups = tcNavGroups(MEMBER_EXTRA);
  assert.deepEqual(groups.map(group => group.id), ['today', 'progress', 'learners', 'chat', 'classGroups', 'teachers', 'audit']);
  assert.deepEqual(groups.map(group => group.label), ['今天', '學習與成績', '學員', '聊天', '班別', '老師', '操作紀錄']);
  // 次層組成與預設（subs[0]）：學員＝學員報名＋訓練安排、班別＝開班與日期＋證照批次＋課程、操作紀錄直達
  const subsOf = id => groups.find(group => group.id === id).subs.map(sub => sub.id);
  assert.deepEqual(subsOf('learners'), ['students', 'arrangement']);
  assert.deepEqual(subsOf('classGroups'), ['classes', 'batches', 'courses']);
  assert.deepEqual(subsOf('audit'), ['audit']);
  assert.deepEqual(subsOf('teachers'), ['teachers']);
  // 三語標籤齊全
  for (const group of groups) assert.ok(group.label && group.labelEn && group.labelTl, group.id);
});

test('管理員代入（無 extraTabs）同步套用：少聊天組、學員只剩學員報名，其餘一致', () => {
  const groups = tcNavGroups([]);
  assert.deepEqual(groups.map(group => group.id), ['today', 'progress', 'learners', 'classGroups', 'teachers', 'audit']);
  assert.deepEqual(groups.find(group => group.id === 'learners').subs.map(sub => sub.id), ['students']);
});

test('舊 tab 值映射：舊 id 直達次層、overview 到今天、progress 直達學習與成績分頁、分組 id 落預設次層', () => {
  const expected = {
    today: 'today', overview: 'today', progress: 'progress',
    students: 'students', arrangement: 'arrangement', chat: 'chat',
    classes: 'classes', batches: 'batches', courses: 'courses',
    teachers: 'teachers', audit: 'audit',
    learners: 'students', classGroups: 'classes', more: 'audit',
  };
  for (const [input, output] of Object.entries(expected)) assert.equal(resolveTcTab(input, MEMBER_EXTRA), output, input);
  // 看不到的次層（管理員代入傳入 chat／arrangement）與認不得的值回傳 null，維持現況不跳
  assert.equal(resolveTcTab('chat', []), null);
  assert.equal(resolveTcTab('arrangement', []), null);
  assert.equal(resolveTcTab('nope', MEMBER_EXTRA), null);
  assert.equal(resolveTcTab(undefined, MEMBER_EXTRA), null);
});

test('內容分頁歸屬分組（主導航 active 判定）：操作紀錄亮自己、舊 more 映射操作紀錄、次層亮所屬組', () => {
  assert.equal(tcGroupForTab('audit', MEMBER_EXTRA), 'audit');
  assert.equal(tcGroupForTab('more', MEMBER_EXTRA), 'audit');
  assert.equal(tcGroupForTab('arrangement', MEMBER_EXTRA), 'learners');
  assert.equal(tcGroupForTab('students', MEMBER_EXTRA), 'learners');
  assert.equal(tcGroupForTab('courses', MEMBER_EXTRA), 'classGroups');
  assert.equal(tcGroupForTab('batches', MEMBER_EXTRA), 'classGroups');
  assert.equal(tcGroupForTab('overview', MEMBER_EXTRA), 'today');
  assert.equal(tcGroupForTab('progress', MEMBER_EXTRA), 'progress');
  assert.equal(tcGroupForTab('progress', []), 'progress', '管理員代入也看得到學習與成績');
  assert.equal(tcGroupForTab('nope', MEMBER_EXTRA), null);
});

test('工作區元件：主導航與管理員按鈕列共用分組、次層切換列、無更多清單頁、舊渲染分支保留', async () => {
  const source = (await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  assert.ok(source.includes("import { resolveTcTab, tcGroupForTab, tcNavGroups } from '@/lib/hr-training-center-nav';"));
  assert.ok(source.includes('const navGroups = tcNavGroups(extraTabIds);'));
  assert.equal(source.split('navGroups.map(group =>').length - 1, 2, '成員底部列與管理員按鈕列各一份分組渲染');
  assert.ok(source.includes("data-tour={`tc-sub-${sub.id}`}"), '次層按鈕有自己的 data-tour');
  assert.ok(!source.includes("{tab === 'more' &&"), '更多清單頁已刪，操作紀錄直達');
  assert.ok(source.includes('paymentInstructionsModal'), '繳費方式設定入口保留在操作紀錄頁');
  // 內容渲染分支 id 全保留（功能邏輯不動）
  for (const id of ['today', 'progress', 'teachers', 'courses', 'classes', 'batches', 'students', 'audit']) {
    assert.ok(source.includes(`{tab === '${id}'`), `渲染分支保留：${id}`);
  }
  assert.ok(source.includes('item.keepMounted ? <div key={item.id} hidden={tab !== item.id}>'), '聊天 keepMounted 保留');
  // 外部跳轉事件不再白名單舊值，全部經 resolveTcTab
  assert.ok(source.includes('resolveTcTab(event.detail.tab, ids)'));
  // 手機底部列總數 <= 6 時平分（nav-show-all）；成員端 7 組時前 5 項高頻入口直接顯示、其餘收進更多
  assert.ok(source.includes("navGroups.length <= 6 ? ' nav-show-all' : ''"));
});

test('導覽 tour 指向新分組，不再指向已收進次層的舊分頁', async () => {
  const onboarding = await readFile(new URL('../src/lib/hr-onboarding.js', import.meta.url), 'utf8');
  for (const id of ['today', 'learners', 'chat', 'classGroups', 'teachers', 'audit']) {
    assert.ok(onboarding.includes(`tc-tab-${id}`), `tour 步驟：${id}`);
  }
  for (const id of ['courses', 'classes', 'batches', 'overview']) {
    assert.ok(!onboarding.includes(`tc-tab-${id}`), `tour 不再指向舊分頁：${id}`);
  }
});

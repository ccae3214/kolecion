import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const management = read('src/components/HrManagement.jsx');
// 只取 NAV 定義區塊，避免子分頁常數裡的同名 id 干擾判斷。
const navBlock = management.slice(management.indexOf('const NAV = ['), management.indexOf('];', management.indexOf('const NAV = [')));
const navIds = [...navBlock.matchAll(/\{ id: '([^']+)'/g)].map(match => match[1]);

test('改版5：雇主／工作者／仲介機構／會員帳號合併成名冊一個入口', () => {
  // 改版 9 後 NAV 再收成 6 項（待處理／案件／聊天／名冊／工作區／操作紀錄），細節見 hr-ui-restructure-9。
  assert.deepEqual(navIds, ['pending', 'cases', 'chat', 'roster', 'workspaces', 'activity']);
  for (const merged of ['employers', 'workers', 'agencies', 'members', 'workflow', 'tasks']) {
    assert.ok(!navIds.includes(merged), `NAV 不再有 ${merged}`);
  }
  assert.ok(management.includes("{ id: 'roster', label: '名冊'"), '名冊入口存在');
  // 名冊子分頁四項，沿用原清單元件渲染。
  for (const [id, label] of [['employers', '雇主'], ['workers', '工作者'], ['agencies', '仲介機構'], ['members', '會員帳號']]) {
    assert.ok(management.includes(`{ id: '${id}', label: '${label}' }`), `名冊子分頁 ${label}`);
    assert.ok(management.includes(`active==='roster'&&rosterView==='${id}'`), `${label} 在名冊內渲染`);
  }
  assert.ok(management.includes('RosterViewTabs'), '名冊子分頁切換元件');
  assert.ok(management.includes("hideAgencies={data.role==='agency'&&data.isAgencyAdmin}"), '仲介管理者仍看不到仲介機構子分頁');
});

test('改版6：案件進度／工作待辦併入案件管理檢視', () => {
  for (const [id, label] of [['cases', '案件清單'], ['workflow', '案件進度'], ['tasks', '工作待辦'], ['orders', '媒合需求單'], ['caseFees', '案件費用'], ['postArrival', '在台工作者管理']]) {
    assert.ok(management.includes(`{ id: '${id}', label: '${label}' }`), `案件管理檢視 ${label}`);
  }
  assert.ok(management.includes("caseView==='workflow'?<WorkflowList"), '案件進度原元件作為案件管理檢視');
  assert.ok(management.includes("caseView==='tasks'?<TaskList"), '工作待辦原元件作為案件管理檢視');
  assert.ok(!management.includes("active==='workflow'"), '不再有獨立 workflow 分頁');
  assert.ok(!management.includes("active==='tasks'"), '不再有獨立 tasks 分頁');
});

test('舊分頁值相容：sessionStorage 與 setActive 跳轉集中映射', () => {
  // setActive 集中映射（改版 9 起抽到 resolveAdminNav，行為測試見 hr-ui-restructure-9）：
  // 名冊四舊值→roster+子分頁，workflow/tasks→cases+檢視。
  assert.ok(management.includes('const resolved = resolveAdminNav(value);'), 'setActive 集中映射');
  const pendingLib = read('src/lib/hr-admin-pending.js');
  assert.ok(pendingLib.includes("ROSTER_VIEWS.includes(value)"), '名冊舊值映射');
  assert.ok(pendingLib.includes("value === 'workflow' || value === 'tasks'"), 'workflow/tasks 舊值映射');
  assert.ok(management.includes("sessionStorage.getItem('hr-admin-active')"), '讀回記住的分頁');
  assert.ok(management.includes("sessionStorage.setItem('hr-admin-active', value)"), '存回原始值，重新整理再映射');
  // 既有跳轉呼叫點不需改、仍傳舊值，由映射接住。
  assert.ok(management.includes("setActive('members')"), '會員申請跳轉');
  assert.ok(management.includes("setActive('workers')") && management.includes("setActive('employers')") && management.includes("setActive('agencies')"), '提醒跳轉');
  assert.ok(read('src/components/HrAgencyDirectory.jsx').includes("navigate('members')"), '仲介目錄跳轉會員帳號');
  assert.ok(management.includes("'tasks','pendingTasks'") && management.includes("'employers',''") && management.includes("'workers',''"), '總覽統計卡跳轉');
  assert.ok(management.includes("open('tasks')"), '總覽所有待辦跳轉');
  // 子分頁切換也存回舊值格式，重新整理回到同一子檢視。
  assert.ok(management.includes("sessionStorage.setItem('hr-admin-active', view)"), '名冊子分頁持久化');
});

test('名冊文案三語與手機底部列同步新 NAV', () => {
  const translations = read('src/lib/hr-translations.jsx');
  assert.ok(translations.includes('"名冊": "Roster"'), '名冊英文（Filipino 沿用 tlText 轉換）');
  assert.ok(translations.includes('"名冊檢視": "Roster views"'));
  // 手機底部列與側欄共用 visibleNav，前 5 項為待處理／案件／聊天／名冊／工作區。
  assert.ok(management.includes('visibleNav.map'), '側欄用 visibleNav');
  assert.ok(management.includes('<HrMobileNavMore total={visibleNav.length} activeIndex={visibleNav.findIndex'), '手機更多按鈕用同一份 NAV');
  assert.deepEqual(navIds.slice(0, 5), ['pending', 'cases', 'chat', 'roster', 'workspaces']);
  // 導覽 tour 指向新入口。
  assert.ok(read('src/lib/hr-onboarding.js').includes('[data-tour="nav-roster"]'));
});

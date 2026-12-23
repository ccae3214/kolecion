// 會員工作區每個分頁都有網址：重新整理、分享連結、上一頁都停在同一個分頁。
// UI 改版第 10 項：主導航按角色重排成 4–5 項，其餘既有分頁收進「更多」；
// 內容分頁 id 與網址不變，舊網址／舊分頁值映射到現在承載該內容的分頁。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WORKSPACE_TAB_PATHS, WORKSPACE_TAB_SLUGS, workspacePathForTab, workspaceTabFromPath, workspaceTabsFor, workspaceMoreTabsFor, workspaceContentTabsFor, resolveWorkspaceTab } from '../src/lib/hr-workspace-routes.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('每個分頁的網址與網址解析互為反函數', () => {
  for (const [tab, path] of Object.entries(WORKSPACE_TAB_PATHS)) {
    assert.equal(workspacePathForTab(tab), path);
    assert.equal(workspaceTabFromPath(path), tab, path);
    assert.equal(workspaceTabFromPath(`${path}/`), tab, `${path}/ 結尾斜線`);
  }
  assert.equal(workspacePathForTab('nope'), '/hr');
});

test('首頁、雇主子頁面與認不得的網址', () => {
  assert.equal(workspaceTabFromPath('/'), 'start');
  assert.equal(workspaceTabFromPath('/hr/matching/new'), 'matching');
  assert.equal(workspaceTabFromPath('/hr/matching/pick/18'), 'matching');
  assert.equal(workspaceTabFromPath('/hr/matching/pick/abc'), null);
  assert.equal(workspaceTabFromPath('/hr/login'), null);
  assert.equal(workspaceTabFromPath('/hr/workers/12'), null);
  assert.equal(workspaceTabFromPath('/hr/constructor'), null, '不能被原型鏈上的名稱騙到');
  assert.equal(workspaceTabFromPath(undefined), 'start');
});

test('/hr/[tab] 只接受分頁網址，不和 login、matching、workers 衝突', () => {
  assert.deepEqual(Object.keys(WORKSPACE_TAB_SLUGS).sort(), ['activity', 'audit-log', 'chat', 'documents', 'more', 'process', 'profile', 'records', 'training']);
  for (const reserved of ['login', 'matching', 'workers']) assert.ok(!Object.hasOwn(WORKSPACE_TAB_SLUGS, reserved));
});

test('主導航按角色重排：雇主 4、工作者 4、仲介 5，更多在最後', () => {
  // 工作者：下一步／訓練課程／聊天／我的資料
  assert.deepEqual(workspaceTabsFor({ role: 'worker' }), ['start', 'training', 'chat', 'activityLog', 'basic']);
  // 雇主：我的需求／文件／聊天／更多
  assert.deepEqual(workspaceTabsFor({ role: 'employer' }), ['matching', 'documents', 'chat', 'more']);
  // 菲律賓仲介：今天要推／工作者／需求與配對／聊天／更多
  assert.deepEqual(workspaceTabsFor({ role: 'agency', agencyType: 'philippines' }), ['start', 'agencyEmployer', 'matching', 'chat', 'more']);
  // 台灣仲介：今天要推／需求與配對／雇主／聊天／更多
  assert.deepEqual(workspaceTabsFor({ role: 'agency', agencyType: 'taiwan' }), ['start', 'matching', 'agencyEmployer', 'chat', 'more']);
  assert.deepEqual(workspaceTabsFor({ role: 'pending' }), []);
  assert.deepEqual(workspaceTabsFor({ role: 'training_center' }), []);
});

test('更多收納其餘既有分頁，內容不刪', () => {
  // 仲介：文件、來台程序、機構資料；操作紀錄只有機構管理者
  assert.deepEqual(workspaceMoreTabsFor({ role: 'agency', agencyType: 'philippines' }), ['documents', 'process', 'basic']);
  assert.deepEqual(workspaceMoreTabsFor({ role: 'agency', agencyType: 'taiwan', isAgencyAdmin: true }), ['documents', 'process', 'auditLog', 'basic']);
  // 雇主：來台程序、仲介／雇主資料、操作紀錄、基本資料
  assert.deepEqual(workspaceMoreTabsFor({ role: 'employer' }), ['process', 'agencyEmployer', 'activityLog', 'basic']);
  // 工作者沒有更多，文件／程序／紀錄併入下一步與我的資料
  assert.deepEqual(workspaceMoreTabsFor({ role: 'worker' }), []);
  // 主導航＋更多 = 所有到達得了的分頁；舊分頁一個不少（雇主 start、工作者 documents 等走別名）
  assert.deepEqual(
    [...workspaceContentTabsFor({ role: 'agency', agencyType: 'taiwan', isAgencyAdmin: true })].sort(),
    ['agencyEmployer', 'auditLog', 'basic', 'chat', 'documents', 'matching', 'more', 'process', 'start'],
  );
  assert.deepEqual(
    [...workspaceContentTabsFor({ role: 'employer' })].sort(),
    ['activityLog', 'agencyEmployer', 'basic', 'chat', 'documents', 'matching', 'more', 'process'],
  );
});

test('舊網址與舊分頁值映射到現在承載內容的分頁', () => {
  // 工作者舊書籤：/hr/documents、/hr/process 落在「下一步」（文件與程序位置同頁），
  // /hr/records、/hr/activity 落在「我的資料」
  assert.equal(resolveWorkspaceTab(workspaceTabFromPath('/hr/documents'), { role: 'worker' }), 'start');
  assert.equal(resolveWorkspaceTab(workspaceTabFromPath('/hr/process'), { role: 'worker' }), 'start');
  assert.equal(resolveWorkspaceTab(workspaceTabFromPath('/hr/records'), { role: 'worker' }), 'basic');
  assert.equal(resolveWorkspaceTab(workspaceTabFromPath('/hr/activity'), { role: 'worker' }), 'activityLog');
  // 雇主舊首頁 /hr（推播深連結也是 /hr）落在「我的需求」
  assert.equal(resolveWorkspaceTab(workspaceTabFromPath('/hr'), { role: 'employer' }), 'matching');
  // 仲介分頁 id 全部不變，舊網址直接落在原分頁（入口改從更多進）
  for (const path of ['/hr', '/hr/matching', '/hr/records', '/hr/documents', '/hr/process', '/hr/chat', '/hr/audit-log', '/hr/profile']) {
    assert.equal(resolveWorkspaceTab(workspaceTabFromPath(path), { role: 'agency' }), workspaceTabFromPath(path), path);
  }
  // 雇主其餘舊網址不變
  for (const path of ['/hr/matching', '/hr/records', '/hr/documents', '/hr/process', '/hr/chat', '/hr/activity', '/hr/profile']) {
    assert.equal(resolveWorkspaceTab(workspaceTabFromPath(path), { role: 'employer' }), workspaceTabFromPath(path), path);
  }
  // 工作者主導航本身不變
  for (const tab of workspaceTabsFor({ role: 'worker' })) assert.equal(resolveWorkspaceTab(tab, { role: 'worker' }), tab);
});

test('會員頁：分頁狀態與網址雙向同步，看不到的分頁回到主導航第一項', () => {
  const portal = read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("const [activeWorkspaceTab,setActiveWorkspaceTab]=useState(pathTab);"));
  assert.ok(portal.includes('setWorkspaceUrl(workspacePathForTab(activeWorkspaceTab));'));
  assert.ok(portal.includes('const resolved = resolveWorkspaceTab(activeWorkspaceTab, { role: data.role });'), '舊分頁值先映射');
  assert.ok(portal.includes('else if (!contentWorkspaceTabs.includes(activeWorkspaceTab)) setActiveWorkspaceTab(visibleWorkspaceTabs[0]);'), '看不到的分頁回主導航第一項');
  assert.ok(portal.includes('{visibleWorkspaceTabs.map(tab=>'), '主導航用同一份分頁清單、依清單順序');
  assert.ok(portal.includes("tab==='more'&&moreWorkspaceTabs.includes(activeWorkspaceTab)"), '在更多收納的分頁時，更多顯示選中');
  assert.ok(!portal.includes('HrMobileNavMore'), '主導航已是 4–5 項，手機底部列不再加展開按鈕');
  assert.ok(!portal.includes('isEmployerMatchingRoute'), '舊的「只有雇主需求頁有網址」邏輯應已移除');
});

test('會員頁：被併入的分頁內容還在，只是換入口', () => {
  const portal = read('../src/components/HrMemberPortal.jsx');
  // 工作者下一步：缺文件（階段文件區）＋課程繼續學＋程序位置（階段卡）一頁
  assert.ok(portal.includes("((activeWorkspaceTab==='documents'&&data.role!=='agency'&&data.role!=='worker')||(activeWorkspaceTab==='basic'&&data.role==='worker'))&&documentsExtra"), '工作者文件併入我的資料、首頁只留下一步（仲介文件走共用元件 slot）');
  assert.ok(portal.includes("training: ['訓練課程'"), '訓練課程獨立分頁入口');
  // 工作者我的資料：仲介／雇主資料與操作紀錄併入
  assert.ok(portal.includes("{activeWorkspaceTab==='activityLog'&&data.role==='worker'&&<HrWorkerActivityLog self/>}"), '工作者操作紀錄獨立分頁');
  // 雇主我的需求三併一：摘要卡在最上方，需求只在下方清單列一次，人選與進度同列
  assert.ok(portal.includes("{activeWorkspaceTab==='matching'&&data.role==='employer'&&!isEmployerSubPage&&<><MemberRoleHome"), '雇主摘要併入我的需求');
  // 更多頁列出收納的分頁
  assert.ok(portal.includes("{activeWorkspaceTab==='more'&&<section className=\"hr-member-card\"><h2>更多</h2>"), '更多頁存在');
});

test('伺服器頁面：/hr/[tab] 給會員、管理員導回 /hr；需求與配對開放給仲介，子頁面只給雇主', () => {
  const tabPage = read('../src/app/hr/[tab]/page.jsx');
  assert.ok(tabPage.includes('if (!Object.hasOwn(WORKSPACE_TAB_SLUGS, tab)) notFound();'));
  assert.ok(tabPage.includes("if (principal?.role === 'admin') redirect('/hr');"));
  assert.ok(tabPage.includes("className={SIDE_NAV_ROLES.has(principal?.role) ? 'hr-side-nav' : undefined}"));
  const theme = tabPage.indexOf("import '@/components/hr-member-admin-theme.css';");
  assert.ok(theme > tabPage.indexOf('hr-member-mobile-nav.css') && theme > tabPage.indexOf('hr-member-side-nav.css'));
  const matching = read('../src/app/hr/matching/[[...view]]/page.jsx');
  assert.ok(matching.includes("if (principal?.role !== 'employer' && principal?.role !== 'agency') redirect('/hr');"));
  assert.ok(matching.includes("if (view.length > 0 && principal.role !== 'employer') redirect('/hr/matching');"));
});

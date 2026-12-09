// 會員工作區每個分頁都有網址：重新整理、分享連結、上一頁都停在同一個分頁。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WORKSPACE_TAB_PATHS, WORKSPACE_TAB_SLUGS, workspacePathForTab, workspaceTabFromPath, workspaceTabsFor } from '../src/lib/hr-workspace-routes.js';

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
  assert.deepEqual(Object.keys(WORKSPACE_TAB_SLUGS).sort(), ['activity', 'audit-log', 'chat', 'documents', 'process', 'profile', 'records', 'training']);
  for (const reserved of ['login', 'matching', 'workers']) assert.ok(!Object.hasOwn(WORKSPACE_TAB_SLUGS, reserved));
});

test('各角色看得到的分頁與選單一致', () => {
  assert.deepEqual(workspaceTabsFor({ role: 'worker' }), ['start', 'agencyEmployer', 'documents', 'process', 'training', 'chat', 'activityLog', 'basic']);
  assert.deepEqual(workspaceTabsFor({ role: 'employer' }), ['start', 'matching', 'agencyEmployer', 'documents', 'process', 'chat', 'activityLog', 'basic']);
  assert.deepEqual(workspaceTabsFor({ role: 'agency' }), ['start', 'matching', 'agencyEmployer', 'documents', 'process', 'chat', 'basic']);
  assert.deepEqual(workspaceTabsFor({ role: 'agency', isAgencyAdmin: true }), ['start', 'matching', 'agencyEmployer', 'documents', 'process', 'chat', 'auditLog', 'basic']);
  assert.deepEqual(workspaceTabsFor({ role: 'pending' }), []);
  assert.deepEqual(workspaceTabsFor({ role: 'training_center' }), []);
});

test('會員頁：分頁狀態與網址雙向同步，看不到的分頁回到工作起點', () => {
  const portal = read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("const [activeWorkspaceTab,setActiveWorkspaceTab]=useState(pathTab);"));
  assert.ok(portal.includes('setWorkspaceUrl(workspacePathForTab(activeWorkspaceTab));'));
  assert.ok(portal.includes('if (workspaceTabUnavailable) setWorkspaceUrl(WORKSPACE_TAB_PATHS.start, { replace: true });'));
  assert.ok(portal.includes('.filter(([tab])=>visibleWorkspaceTabs.includes(tab)).map('), '選單用同一份分頁清單');
  assert.ok(!portal.includes('isEmployerMatchingRoute'), '舊的「只有雇主需求頁有網址」邏輯應已移除');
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
const portal = read('src/components/HrMemberPortal.jsx');
const admin = read('src/components/HrAdminAgencyWorkspace.jsx');

test('改版11：成員端與管理員代入版共用同一套分頁元件，不再各寫一份', () => {
  assert.match(portal, /import HrAgencyWorkspaceTabs, \{ EmployerOrderForm, canEditEmployerOrder, focusOrderField \} from '@\/components\/HrAgencyWorkspaceTabs'/);
  assert.match(admin, /import HrAgencyWorkspaceTabs, \{ agencyWorkspaceTabs, agencyWorkspaceMoreTabs, focusOrderField \} from '@\/components\/HrAgencyWorkspaceTabs'/);
  assert.match(portal, /<HrAgencyWorkspaceTabs mode="member"/);
  assert.match(admin, /<HrAgencyWorkspaceTabs\s+mode="admin"/);
  // 分頁內容只在共用元件出現一份，兩個父層不再複製。
  for (const marker of ['雇主需求與媒合進度', '收到的工作需求與指定工作者', '<h2>代雇主操作</h2>', '<h2>進度管理</h2>']) {
    assert.ok(tabs.includes(marker), `共用元件有「${marker}」`);
    assert.ok(!portal.includes(marker), `成員端不再複製「${marker}」`);
    assert.ok(!admin.includes(marker), `管理員版不再複製「${marker}」`);
  }
});

test('改版11＋第二輪16：分頁定義共用，管理員版主導航／更多由成員端推導、名稱一致', () => {
  assert.match(tabs, /export function agencyWorkspacePrimaryTabs\(\{ agencyType, mode \}\)/);
  assert.match(tabs, /export function agencyWorkspaceMoreTabs\(\{ agencyType, mode \}\)/);
  // 順序與收納不另寫一份：管理員版走 hr-workspace-routes 的推導函式。
  assert.match(tabs, /adminAgencyPrimaryTabsFor\(agencyType\)/);
  assert.match(tabs, /adminAgencyMoreTabsFor\(agencyType\)/);
  // 管理員專屬進度管理保留在菲版「更多」；成員端聊天管理員版沒有（在管理頁）。
  assert.match(tabs, /progressManage: \['進度管理', Route\]/);
  assert.match(tabs, /chat: \['聊天', MessagesSquare\]/);
  // 兩邊同名分頁（與成員端 workspaceTabMeta 逐字一致，不再有雇主資料／必要文件／仲介機構資料）。
  for (const label of ['今天要推', '需求與配對', '雇主', '工作者', '文件', '來台程序', '操作紀錄', '機構資料', '更多']) {
    assert.ok(tabs.includes(`'${label}'`), `分頁「${label}」在共用定義`);
  }
  for (const oldLabel of ['雇主資料', '工作者資料', '必要文件', '仲介機構資料', '聊天室']) {
    assert.ok(!tabs.includes(`'${oldLabel}'`), `舊分頁名「${oldLabel}」已對齊成員端`);
  }
  // 成員端看得到哪些分頁由第 10 項 workspaceTabsFor 決定（仲介 5 項＋更多收納），
  // 共用元件的 agencyWorkspaceTabs 只給管理員代入版 nav 用，成員端不拿它顯示。
  const routes = read('src/lib/hr-workspace-routes.js');
  assert.match(routes, /export function workspaceTabsFor/);
  assert.match(portal, /workspaceTabsFor\(\{ role: data\.role, agencyType: data\.agencyType \}\)/);
  assert.ok(portal.includes('{visibleWorkspaceTabs.map(tab=>'), '成員端主導航直接依 workspaceTabsFor 顯示');
  assert.ok(!portal.includes('agencyWorkspaceTabs'), '成員端不用共用元件的分頁集合顯示');
});

test('改版11：權限紅線——成員端不帶 agencyId，管理員版才帶選定機構', () => {
  // 共用元件內只有 admin 模式把 agencyId 傳給子元件查詢，成員端一律 null（伺服器推導自己機構）。
  assert.match(tabs, /const scopedAgencyId = isAdmin \? agencyId : null;/);
  for (const component of ['HrAgencyProfile', 'HrAgencyAuditLog', 'HrPostArrival', 'HrAgencyWorkerRequests', 'HrEmployerDocuments', 'HrAgencyRecords', 'HrWelfareFollowups']) {
    assert.match(tabs, new RegExp(`<${component}[^>]*agencyId=\\{scopedAgencyId\\}`), `${component} 用 scopedAgencyId`);
  }
  // agencyId 原值只用在內部過濾（MatchingOrders），不進子元件查詢。
  assert.doesNotMatch(tabs, /<(HrAgencyProfile|HrAgencyAuditLog|HrPostArrival|HrAgencyWorkerRequests|HrEmployerDocuments|HrAgencyRecords|HrWelfareFollowups)[^>]*agencyId=\{agencyId\}/);
  // 成員端資料是伺服器回傳的自己機構資料，不傳 matchingData 全量資料。
  assert.match(portal, /agencyId=\{data\.agencyId\} data=\{data\}/);
  assert.doesNotMatch(portal, /matchingData=/);
  // 管理員版 data 是依選定機構過濾的 own，matchingData 才是全量（查派工需求單用）。
  assert.match(admin, /data=\{\{ role: 'agency', agencyType: type, agencyId: agency\.id, \.\.\.own \}\}/);
  assert.match(admin, /matchingData=\{data\}/);
  assert.match(admin, /const employers = \(data\?\.employers \|\| \[\]\)\.filter\(item => Number\(item\.agency_id\) === Number\(agencyId\)\)/);
  // 管理員版派工／路線列表再依選定機構過濾，成員端靠伺服器限縮。
  assert.match(tabs, /Number\(dispatch\.taiwan_agency_id\) === Number\(agencyId\)/);
  assert.match(tabs, /Number\(route\.philippines_agency_id\) === Number\(agencyId\)/);
  // 操作紀錄：成員端只給機構管理者，管理員版恆可看。
  assert.match(tabs, /activeTab === 'auditLog' && \(isAdmin \|\| isAgencyAdmin\)/);
  assert.match(portal, /isAgencyAdmin=\{data\.isAgencyAdmin\}/);
});

test('改版11：API 差異留在父層 handler，沒有因共用而混用', () => {
  // 建立／編輯需求單：成員端 job-order／job-order-update，管理員 admin 專用 type。
  assert.match(portal, /type:'job-order',employerId:Number\(employer\.id\)/);
  assert.match(portal, /type:'job-order-update',id:order\.id/);
  assert.match(admin, /type: 'job-order-admin-create', employerId: Number\(employer\.id\)/);
  assert.match(admin, /type: 'job-order-admin-update', id: order\.id/);
  assert.doesNotMatch(admin, /type: 'job-order',/);
  // 工作者儲存：管理員帶指定 agencyId，成員端不帶（伺服器限縮自己機構）。
  assert.match(admin, /type: 'worker', id: editingWorker\.id, agencyId: agency\.id/);
  assert.match(portal, /type:'worker', \.\.\.\(editingWorker \? \{id:editingWorker\.id\} : \{\}\), \.\.\.workerForm/);
  // 案件狀態與工作者狀態 payload 兩邊不同，維持原樣。
  assert.match(admin, /type: 'case-status', id: caseItem\.id, status/);
  assert.match(portal, /type:'case',id:item\.id,status/);
  assert.match(admin, /type: 'worker', id: worker\.id, status: worker\.status === 'active' \? 'inactive' : 'active'/);
  assert.match(portal, /type:'worker',id:item\.id,active:item\.status!=='active'/);
});

test('改版11：管理員版 sessionStorage 分頁／機構／代操作雇主記憶相容', () => {
  assert.match(admin, /`hr-agency-workspace-tab-\$\{type\}`/);
  assert.match(admin, /`hr-agency-workspace-agency-\$\{type\}`/);
  assert.match(admin, /`hr-agency-workspace-act-employer-\$\{type\}`/);
  // 切換機構清掉代操作雇主並回工作起點，避免選到別間機構的雇主。
  assert.match(admin, /setActEmployerId\(''\); setEditingOrderId\(null\); setActiveTab\('start'\)/);
});

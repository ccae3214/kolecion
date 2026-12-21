import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  workspaceTabsFor,
  workspaceMoreTabsFor,
  adminAgencyPrimaryTabsFor,
  adminAgencyMoreTabsFor,
  resolveAdminAgencyTab,
} from '../src/lib/hr-workspace-routes.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
const admin = read('src/components/HrAdminAgencyWorkspace.jsx');
const portal = read('src/components/HrMemberPortal.jsx');
const processRoutes = read('src/components/HrProcessRoutes.jsx');

test('第二輪16：管理員主導航由成員端推導（拿掉聊天），順序與成員端一致', () => {
  assert.deepEqual(adminAgencyPrimaryTabsFor('taiwan'), ['start', 'matching', 'agencyEmployer', 'more']);
  assert.deepEqual(adminAgencyPrimaryTabsFor('philippines'), ['start', 'agencyEmployer', 'matching', 'more']);
  for (const agencyType of ['taiwan', 'philippines']) {
    assert.deepEqual(
      adminAgencyPrimaryTabsFor(agencyType),
      workspaceTabsFor({ role: 'agency', agencyType }).filter(tab => tab !== 'chat'),
    );
  }
});

test('第二輪16：管理員「更多」收納與成員端一致，菲版多進度管理、操作紀錄恆可看', () => {
  assert.deepEqual(adminAgencyMoreTabsFor('taiwan'), ['documents', 'process', 'auditLog', 'basic']);
  assert.deepEqual(adminAgencyMoreTabsFor('philippines'), ['documents', 'process', 'progressManage', 'auditLog', 'basic']);
  assert.deepEqual(adminAgencyMoreTabsFor('taiwan'), workspaceMoreTabsFor({ role: 'agency', isAgencyAdmin: true }));
  // 主導航＋更多不重複、舊版全攤的 7–8 項都在（只是入口收斂）。
  for (const agencyType of ['taiwan', 'philippines']) {
    const all = [...adminAgencyPrimaryTabsFor(agencyType), ...adminAgencyMoreTabsFor(agencyType)];
    assert.equal(new Set(all).size, all.length);
    for (const tab of ['start', 'matching', 'agencyEmployer', 'documents', 'process', 'auditLog', 'basic']) {
      assert.ok(all.includes(tab), `${agencyType} 仍到得了 ${tab}`);
    }
  }
  assert.ok(adminAgencyMoreTabsFor('philippines').includes('progressManage'));
});

test('第二輪16：舊分頁記憶相容，認不得的值回今天要推', () => {
  for (const saved of ['start', 'matching', 'agencyEmployer', 'documents', 'process', 'auditLog', 'basic', 'more']) {
    assert.equal(resolveAdminAgencyTab(saved, 'taiwan'), saved);
    assert.equal(resolveAdminAgencyTab(saved, 'philippines'), saved);
  }
  assert.equal(resolveAdminAgencyTab('progressManage', 'philippines'), 'progressManage');
  // 台版沒有進度管理、成員端聊天管理員版沒有、亂值都不讓畫面空白。
  assert.equal(resolveAdminAgencyTab('progressManage', 'taiwan'), 'start');
  assert.equal(resolveAdminAgencyTab('chat', 'philippines'), 'start');
  assert.equal(resolveAdminAgencyTab('nonsense', 'taiwan'), 'start');
  assert.equal(resolveAdminAgencyTab('', 'taiwan'), 'start');
  assert.equal(resolveAdminAgencyTab(null, 'taiwan'), 'start');
  // 父層讀 sessionStorage 時真的走這個解析。
  assert.match(admin, /resolveAdminAgencyTab\(saved, type\)/);
});

test('第二輪16：管理員 nav 只排主導航，收在更多裡的分頁亮「更多」', () => {
  assert.match(admin, /const tabs = agencyWorkspaceTabs\(\{ agencyType: type, mode: 'admin' \}\)/);
  assert.match(admin, /const moreTabs = agencyWorkspaceMoreTabs\(\{ agencyType: type, mode: 'admin' \}\)/);
  assert.match(admin, /tab === 'more' && moreTabs\.some\(\(\[moreTab\]\) => moreTab === activeTab\)/);
  // 舊的手機展開式更多（HrMobileNavMore）拿掉，更多是真分頁、與成員端同一種清單頁。
  assert.ok(!admin.includes('HrMobileNavMore'));
  assert.match(tabs, /activeTab === 'more' && isAdmin/);
  assert.match(tabs, /className="workspace-more-list"/);
  // 聊天與相互認證不在代入工作區，明示去哪處理，不留死巷。
  assert.ok(tabs.includes('聊天在管理頁「聊天」處理（不分機構）'));
  assert.ok(tabs.includes('仲介相互認證在管理頁「名冊」的「仲介機構」處理'));
});

test('第二輪16：來台程序不再唯讀，兩邊共用同一套步驟編輯', () => {
  // 步驟編輯抽成共用元件，成員端與共用分頁都用它，不再各寫一份。
  assert.match(processRoutes, /export default function HrProcessRoutes/);
  assert.match(portal, /import HrProcessRoutes from '@\/components\/HrProcessRoutes'/);
  assert.match(tabs, /import HrProcessRoutes from '@\/components\/HrProcessRoutes'/);
  assert.ok(!portal.includes('function ProcessRoutes'));
  assert.ok(!tabs.includes('slots.processCaseExtra'), '程序編輯不再是成員端專屬 slot');
  // 管理員全部步驟可編、成員端依分工；儲存走父層既有 application-step。
  assert.match(tabs, /canEditStep=\{step => isAdmin \|\| canManageStep\('agency', agencyType, step\.step_key\)\}/);
  assert.match(tabs, /onSave=\{handlers\.saveApplicationStep\}/);
  assert.match(admin, /type: 'application-step', caseId: step\.case_id, stepKey: step\.step_key/);
  assert.match(portal, /saveApplicationStep, saveApplicationSteps, stepSaving \}\} act=/);
  // 搜尋與下一步標示管理員版也有（以前搜尋框與下一步小字都排除管理員）。
  assert.ok(!tabs.includes("!isAdmin && (data.cases || []).length > 3"));
  assert.ok(!tabs.includes("const query = isAdmin ? ''"));
  assert.ok(!tabs.includes('{!isAdmin && <small>'));
});

test('第二輪16：文件分頁不再唯讀，管理員同一頁可審核／上傳／標示適用', () => {
  assert.match(tabs, /function AdminWorkerDocuments/);
  // 沿用既有 API（本來就開放系統管理員），不新增、不放寬權限。
  assert.match(tabs, /type: 'review', submissionId: item\.latest_submission_id/);
  assert.match(tabs, /type: 'requirement-applicability', requirementId: item\.id/);
  assert.match(tabs, /fetch\('\/api\/hr\/documents', \{ method: 'POST', body: form \}\)/);
  for (const label of ['核准文件', '退回補件', '退回並通知工作者', '上傳文件', '重新上傳', '標示不適用', '檢視']) {
    assert.ok(tabs.includes(label), `文件卡有「${label}」動作`);
  }
  // 台版與菲版管理員都接上；成員端維持 slot（台版唯讀檢視、菲版自己的審核卡）。
  assert.equal(tabs.split('<AdminWorkerDocuments').length - 1, 2);
  assert.match(tabs, /isAdmin \? <AdminWorkerDocuments[^>]*\/> : slots\.documentsExtra/);
  // 台版案件工作者不在 data.workers，名單從全量 matchingData 依 requirements 反推。
  assert.match(tabs, /const pool = matchingData\?\.workers \|\| data\.workers \|\| \[\]/);
});

test('第二輪16：台版管理員「雇主」分頁補上案件相關工作者列表', () => {
  assert.match(tabs, /const recordsWorkers = isAdmin && isTaiwan/);
  assert.match(tabs, /\(matchingData\?\.workers \|\| \[\]\)\.filter\(person => \(data\.cases \|\| \[\]\)\.some/);
  assert.ok(!tabs.includes("(isAdmin ? !isTaiwan : true)"), '工作者列表不再排除台版管理員');
});

test('第二輪16：權限紅線不變，成員端 agencyId 一律 null、API 差異保留', () => {
  assert.match(tabs, /const scopedAgencyId = isAdmin \? agencyId : null;/);
  assert.match(admin, /type: 'job-order-admin-create'/);
  assert.match(admin, /type: 'job-order-admin-update'/);
  assert.doesNotMatch(admin, /type: 'job-order',/);
  // 文件／程序動作不帶 agencyId，伺服器依登入身分判斷（管理員全開、成員限自己機構）。
  assert.ok(!tabs.includes("type: 'review', submissionId: item.latest_submission_id, decision, reason, agencyId"));
});

test('第二輪16：新文案三語同步（英文與菲律賓語字典都有）', () => {
  const en = read('src/lib/hr-translations.jsx');
  const tl = read('src/data/tl-dictionary.js');
  const zh = '聊天在管理頁「聊天」處理（不分機構）；仲介相互認證在管理頁「名冊」的「仲介機構」處理。';
  assert.ok(en.includes(`"${zh}"`), '英文字典有更多頁提示');
  assert.ok(tl.includes('Ang chat ay hinahawakan'), '菲律賓語字典有更多頁提示');
});

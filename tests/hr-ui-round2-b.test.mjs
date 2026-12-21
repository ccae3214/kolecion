import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const portal = read('src/components/HrMemberPortal.jsx');

test('第1項 死按鈕：工作者／雇主首頁按鈕捲到同頁區塊，不跳回本頁', () => {
  assert.ok(portal.includes("scrollToHomeSection('worker-documents')"), '工作者按鈕捲到文件／程序區塊');
  assert.ok(portal.includes("scrollToHomeSection('employer-orders')"), '雇主按鈕捲到需求清單');
  assert.ok(portal.includes('id="worker-documents"') && portal.includes('id="employer-orders"'), '捲動目標區塊有 id');
  assert.ok(!portal.includes("openTab('matching')") && !portal.includes("openTab('documents')") && !portal.includes("openTab('process')"), '首頁不再有跳回本頁的按鈕');
  assert.ok(!portal.includes('前往我的需求'), '雇主摘要不再有跳回本頁的「前往我的需求」');
  const journey = read('src/components/HrJourney.jsx');
  assert.ok(journey.includes("getElementById('worker-documents')"), '工作者下一步卡按鈕捲到文件區塊');
});

test('第2項 死碼與舊名：HrPendingDocuments／AgencyList 刪除、工作起點改今天要推', () => {
  assert.ok(!existsSync(new URL('../src/components/HrPendingDocuments.jsx', import.meta.url)), 'HrPendingDocuments 死檔已刪');
  assert.ok(!read('src/components/HrManagement.jsx').includes('AgencyList'), 'AgencyList 死碼已刪');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.ok(!tabs.includes('工作起點') && tabs.includes("['start', '今天要推'"), '管理員分頁改今天要推');
  const workflow = read('src/lib/hr-workflow.js');
  assert.ok(!workflow.includes('工作起點'), '下一步卡標題不再用工作起點');
  assert.ok(read('src/lib/hr-agency-today.js').includes("task.title === '今天要推'"), '通用開場過濾同步新名');
  assert.ok(!read('src/lib/hr-intro-video.js').includes('工作起點'), '導覽文案同步');
  assert.ok(portal.includes('<strong>目前沒有需求單。</strong>'), '空狀態文案統一「目前沒有…。」');
});

test('第4項 手機底部列：窄螢幕平分、不切掉最後一項', () => {
  const adminCss = read('src/components/hr-admin-mobile-nav.css');
  assert.ok(!adminCss.includes('min-width: 66px'), '管理員 6 項拿掉 min-width');
  assert.ok(adminCss.includes('nav.nav-show-all { overflow-x: hidden; }'), '管理員 6 項不橫滑');
  const memberCss = read('src/components/hr-member-mobile-nav.css');
  assert.ok(!memberCss.includes('clamp(72px'), '會員底部列拿掉 72px 下限');
  assert.ok(memberCss.includes('flex: 1 1 0;'), '仲介 5 項平分，「更多」不被切');
  const agencyCss = read('src/components/HrAdminAgencyWorkspace.module.css');
  assert.ok(!agencyCss.includes('min-width: 72px'), '管理員代入工作區底部列拿掉 min-width');
});

test('第9項 雇主三併一、工作者去重、基本資料刪一軌', () => {
  // 雇主：摘要卡不重列需求，進度在需求列上
  assert.ok(!portal.includes('orders.slice(0,5)'), '摘要卡不再重列需求');
  assert.ok(portal.includes('className="job-order-next"'), '進度（下一步）在需求列上，收合也看得到');
  assert.ok(portal.includes('<HrStartHelp role={data.role} />'), '使用導覽入口保留在摘要卡');
  // 工作者：待補數只留指標一處，空狀態只講一次
  assert.ok(!portal.includes('member-home-alert'), '不再加警示句重講待補數');
  assert.ok(!portal.includes('尚未建立需求單'), '雇主空狀態只剩需求清單一處');
  const journey = read('src/components/HrJourney.jsx');
  assert.ok(journey.includes('{!isWorker && <strong>{task.count}'), '工作者下一步卡不再重複待補數字');
  // 基本資料：右上圖示刪除，只留分頁（工作者底部列／雇主仲介更多）
  assert.ok(!portal.includes('hr-header-icon-button'), '右上基本資料圖示已刪');
  assert.ok(portal.includes("basic: [data.role === 'worker' ? '我的資料'"), '分頁入口保留');
  assert.ok(!read('src/lib/hr-onboarding.js').includes('人像圖示'), '導覽文案同步刪圖示說明');
});

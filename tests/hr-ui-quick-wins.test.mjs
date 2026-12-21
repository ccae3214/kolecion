import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('快速勝利1：頂欄不再有待審文件鈴鐺，提醒卡不再列聊天室未讀', () => {
  const management = read('src/components/HrManagement.jsx');
  assert.ok(!management.includes('HrPendingDocuments'), '待審文件入口保留在文件分頁與總覽，頂欄不重複');
  const reminders = read('src/components/HrReminders.jsx');
  assert.ok(!reminders.includes('聊天室未讀'), '聊天未讀改由聊天分頁徽章顯示');
  assert.ok(reminders.includes('inboxItems.slice(0, 5)') && reminders.includes('derivedItems.slice(0, 5)'), '通知與待處理事項兩區各先顯示最急 5 個（第三輪第 7 項拆義）');
  assert.ok(reminders.includes('查看全部提醒'), '其餘提醒可展開查看全部');
  assert.match(reminders, /rank: item\.overdue \? 0 : 3/, '逾期到期排最前面');
  assert.ok(management.includes('HrChatUnreadBadge'), '管理員聊天入口有未讀徽章');
  assert.ok(read('src/components/HrMemberPortal.jsx').includes('HrChatUnreadBadge'), '會員聊天分頁有未讀徽章');
});

test('快速勝利2：全站統一名稱', () => {
  const management = read('src/components/HrManagement.jsx');
  assert.ok(management.includes("label: '雇主'"), '雇主／客戶改名雇主');
  assert.ok(management.includes("label: '案件進度'"), '訓練與來台進度改名案件進度');
  assert.ok(!management.includes('雇主／客戶'));
  assert.ok(!management.includes('訓練與來台進度'));
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("activityLog: ['操作紀錄', History]"), '活動紀錄改名操作紀錄（第 10 項分頁標籤表）');
  assert.ok(!portal.includes("'活動紀錄'"));
  const translations = read('src/lib/hr-translations.jsx');
  assert.ok(translations.includes("'案件進度': 'Case progress'"));
  assert.ok(translations.includes("'查看全部提醒': 'View all reminders'"));
});

test('快速勝利3：手機底部列前 5 項＋更多，各角色導航都套用', () => {
  for (const file of ['src/components/HrManagement.jsx', 'src/components/HrTrainingCenterWorkspace.jsx']) {
    assert.ok(read(file).includes('HrMobileNavMore'), `${file} 有更多按鈕`);
  }
  // 管理員代入仲介工作區（第二輪16）主導航已收斂成 4 項含真「更多」分頁，不再疊展開按鈕。
  const adminAgency = read('src/components/HrAdminAgencyWorkspace.jsx');
  assert.ok(!adminAgency.includes('HrMobileNavMore'), '代入工作區用更多分頁，不用展開按鈕');
  assert.ok(adminAgency.includes('agencyWorkspaceMoreTabs'), '代入工作區更多收納由共用定義推導');
  // 會員端主導航已是第 10 項的 4–5 項＋「更多」分頁，不再疊手機展開按鈕。
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.ok(!portal.includes('HrMobileNavMore'), '會員端用更多分頁，不用展開按鈕');
  assert.ok(portal.includes("more: ['更多', Ellipsis]"), '會員端更多分頁在主導航');
  const adminCss = read('src/components/hr-admin-mobile-nav.css');
  assert.ok(adminCss.includes('button:nth-of-type(n+6):not(.hr-nav-more)'), '管理員底部列隱藏第 6 項起');
  assert.ok(adminCss.includes('nav.nav-expanded'), '管理員更多可展開');
  const memberCss = read('src/components/hr-member-mobile-nav.css');
  assert.ok(memberCss.includes('button:nth-of-type(n+6):not(.hr-nav-more)'), '會員底部列隱藏第 6 項起');
  assert.ok(memberCss.includes('nav.workspace-tabs > button.hr-nav-more { display: none; }'), '桌機不顯示更多按鈕');
});

test('更多只剩一項時拿掉：總數 <= 6 全部直接排，不多點一層', () => {
  const more = read('src/components/HrMobileNavMore.jsx');
  assert.ok(more.includes('total <= 6'), '總數 <= 6 不顯示更多按鈕');
  // 管理員導航 6 項（操作紀錄是第 6 項），手機底部列直接顯示，不收進更多。
  const management = read('src/components/HrManagement.jsx');
  assert.ok(management.includes('<HrMobileNavMore total={visibleNav.length}'), '管理員傳入導航總數');
  assert.ok(management.includes("visibleNav.length <= 6 ? ' nav-show-all'"), '管理員 6 項全部直接排');
  // 訓練中心第二輪第 13 項後 5 組＋更多共 6 項，底部列全部直接排；
  // 代入仲介工作區（第二輪16）已收斂成主導航 4 項＋更多分頁，不再需要展開式更多。
  assert.ok(read('src/components/HrTrainingCenterWorkspace.jsx').includes('<HrMobileNavMore total={navGroups.length}'));
  assert.ok(read('src/components/HrTrainingCenterWorkspace.jsx').includes("navGroups.length <= 6 ? ' nav-show-all'"), '訓練中心 6 項全部直接排');
  assert.ok(!read('src/components/HrAdminAgencyWorkspace.module.css').includes('nav-show-all'), '代入工作區主導航 4 項全排，不需 nav-show-all');
  for (const css of ['src/components/hr-admin-mobile-nav.css', 'src/components/hr-member-mobile-nav.css']) {
    assert.ok(read(css).includes('nav-show-all'), `${css} nav-show-all 不隱藏第 6 項`);
  }
});

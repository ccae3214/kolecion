import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// 第三輪改善第 1、2、3、7 項的迴歸測試（靜態斷言）：
// 1 手機輸入 16px＋次要觸控目標 40px+；2 確認框重述動詞＋清原生對話框；
// 3 管理端 sticky toast＋空狀態清除篩選；7 鈴鐺拆義＋聊天徽章單位統一。
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [globals, mgmtCss, memberCss, remindersCss] = await Promise.all([
  read('src/app/globals.css'),
  read('src/components/HrManagement.module.css'),
  read('src/components/hr-member-mobile-nav.css'),
  read('src/components/HrReminders.module.css'),
]);

test('第 1 項：手機輸入字級 16px（消除 iOS 聚焦放大），桌面不動', () => {
  assert.match(globals, /@media \(max-width: 820px\) \{[^}]*input:not\(\[type="checkbox"\]\)[^}]*select,\s*textarea \{\s*font-size: 16px !important;/s);
});

test('第 1 項：管理端次要觸控目標手機補到 40px+', () => {
  const mobile = mgmtCss.slice(mgmtCss.indexOf('第三輪第 1 項'));
  for (const selector of ['.filterChip,.filterChipActive{min-height:40px', '.viewTab,.viewTabActive{min-height:40px', '.queueActions .smallButton{min-height:40px', '.smallButton,.smallPrimary{min-height:40px', '.iconButton,.menuButton{width:40px;height:40px}']) {
    assert.ok(mobile.includes(selector), `missing ${selector}`);
  }
  assert.match(memberCss, /@media \(max-width: 720px\) \{[^}]*button\.light-action[\s\S]*?min-height: 40px;/);
  assert.match(remindersCss, /@media\(max-width:720px\)\{\.bellButton\{width:40px;height:40px\}\}/);
});

test('第 2 項：hrConfirm 呼叫補 confirmLabel 重述動詞（訓練中心檔由另一組負責，不在此列）', async () => {
  const files = [
    'src/components/HrOrderAssist.jsx', 'src/components/HrMemberPortal.jsx', 'src/components/HrManagement.jsx',
    'src/components/HrEmployerRequestReview.jsx', 'src/components/HrEmployerDocuments.jsx',
    'src/components/HrCandidateDeposit.jsx', 'src/components/HrAgencyRecords.jsx',
    'src/components/HrAgencyProfile.jsx', 'src/components/HrAgencyCertifications.jsx',
    'src/components/HrAdminAgencyWorkspace.jsx', 'src/components/HrAgencyWorkerRequests.jsx',
  ];
  for (const file of files) {
    const source = await read(file);
    // 每個 hrConfirm( 呼叫（含跨行）都要在同一個呼叫裡帶 confirmLabel
    const calls = source.split('hrConfirm(').slice(1);
    assert.ok(calls.length > 0, `${file} 應有 hrConfirm 呼叫`);
    for (const call of calls) {
      assert.ok(call.slice(0, 400).includes('confirmLabel'), `${file} 有 hrConfirm 未補 confirmLabel: ${call.slice(0, 120)}`);
    }
  }
  const translations = await read('src/lib/hr-translations.jsx');
  for (const label of ['刪除需求單', '刪除雇主', '刪除案件', '刪除仲介機構', '刪除申請', '清除履歷', '拒絕申請', '解除認證', '撤回申請', '登記訂金']) {
    assert.ok(translations.includes(`'${label}':`), `缺 ${label} 英文對照`);
  }
});

test('第 2 項：最後 window.confirm 與 alert 已清掉，改站內對話框／inline 錯誤', async () => {
  const adminWorkspace = await read('src/components/HrAdminAgencyWorkspace.jsx');
  assert.ok(!adminWorkspace.includes('window.confirm'));
  assert.match(adminWorkspace, /hrConfirm\(translateHrText\(`確定要移除工作者/);
  assert.ok(adminWorkspace.includes("confirmLabel: translateHrText('移除工作者', lang)"));
  const contact = await read('src/components/ContactModal.jsx');
  assert.ok(!/(^|[^.\w])alert\(/.test(contact));
  assert.match(contact, /formStatus === 'error'/);
  assert.match(contact, /role="alert"/);
});

test('第 3 項：管理端訊息橫幅 sticky toast，成功自動收起、錯誤留到關閉', async () => {
  assert.match(mgmtCss, /\.message\{position:sticky;top:76px;z-index:40;/);
  const mgmt = await read('src/components/HrManagement.jsx');
  assert.match(mgmt, /message\?\.type !== 'success'/);
  assert.match(mgmt, /setTimeout\(\(\) => setMessage\(null\), 6000\)/);
  assert.match(mgmt, /role=\{message\.type==='error'\?'alert':'status'\}/);
});

test('第 3 項：管理端篩選無結果空狀態給清除篩選鈕', async () => {
  const mgmt = await read('src/components/HrManagement.jsx');
  for (const snippet of [
    "action={filtersActive?'清除全部篩選':'新增案件'} onClick={filtersActive?clearFilters:add}",
    'action="清除搜尋" onClick={()=>setSearch(\'\')}',
    "action={filtersActive?'清除全部篩選':cases.length?'新增待辦':null}",
    "action={filtersActive?'清除全部篩選':cases.length?'新增文件要求':null}",
    "action=\"清除全部篩選\" onClick={()=>{setSearch('');setTypeFilter('all');}}",
    "action=\"清除全部篩選\" onClick={()=>{setSearch('');setIncompleteOnly(false);}}",
  ]) {
    assert.ok(mgmt.includes(snippet), `missing ${snippet}`);
  }
  const directory = await read('src/components/HrAgencyDirectory.jsx');
  assert.match(directory, /onClick=\{\(\) => \{ setSearch\(''\); setType\('all'\); \}\}>清除全部篩選/);
  const workflow = await read('src/components/HrWorkflowProgress.jsx');
  assert.match(workflow, /onClick=\{\(\) => setSearch\(''\)\}>清除搜尋/);
  const activity = await read('src/components/HrActivityLog.jsx');
  assert.match(activity, /Object\.values\(applied\)\.some\(Boolean\) && <button type="button" onClick=\{clear\}>/);
});

test('第 7 項：鈴鐺徽章只計收件匣未讀，推導待辦獨立區不計徽章', async () => {
  const reminders = await read('src/components/HrReminders.jsx');
  assert.match(reminders, /const badgeCount = Math\.max\(0, inbox\.unread - duplicateExpiryUnread\);/);
  assert.match(reminders, /const derivedCount = dateReminders\.length \+ expiryReminders\.length \+ trainingReminders\.length \+ profileReminders\.length;/);
  assert.ok(!reminders.includes('reminderCount'), '舊的混合計數應已移除');
  assert.match(reminders, /const shownCount = loading \? 0 : badgeCount;/);
  assert.ok(reminders.includes('todoHeading') && reminders.includes('todoNote'));
  assert.ok(reminders.includes('inboxCopy.unreadUnit(badgeCount)'));
  assert.ok(reminders.includes('inboxCopy.todoUnit(derivedCount)'));
});

test('第 7 項：聊天徽章與佇列同單位（未讀房間數）並標單位', async () => {
  const badge = await read('src/components/HrChatUnreadBadge.jsx');
  assert.match(badge, /filter\(room => Number\(room\.unreadCount \|\| 0\) > 0\)\.length/);
  assert.ok(badge.includes('未讀聊天室 ${count} 間'));
  const mgmt = await read('src/components/HrManagement.jsx');
  assert.ok(mgmt.includes("item.key==='chat'?`${item.count} 間`:item.count"));
});

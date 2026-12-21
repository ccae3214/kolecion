import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('機構資料與機構紀錄元件可指定仲介（系統管理者用 agencyId），不指定時維持原本行為', async () => {
  const profile = await read('../src/components/HrAgencyProfile.jsx');
  assert.match(profile, /export default function HrAgencyProfile\(\{ onSaved, agencyId = null \}\)/);
  assert.match(profile, /agency-profile\$\{agencyId \? `\?agencyId=\$\{encodeURIComponent\(agencyId\)\}` : ''\}/);
  assert.match(profile, /JSON\.stringify\(agencyId \? \{ \.\.\.form, agencyId \} : form\)/);
  assert.match(profile, /if \(agencyId\) body\.set\('agencyId', String\(agencyId\)\)/);
  assert.match(profile, /\[lang, agencyId\]/, '換仲介要重新讀取');

  const records = await read('../src/components/HrAgencyRecords.jsx');
  assert.match(records, /HrAgencyRecords\(\{ employers = \[\], jobOrders = \[\], cases = \[\], agencyId = null \}\)/);
  assert.match(records, /agency-records\$\{agencyId \? `\?agencyId=\$\{encodeURIComponent\(agencyId\)\}` : ''\}/);
  assert.match(records, /\.\.\.\(agencyId \? \{ agencyId \} : \{\}\), kind: form\.kind/);
});

test('管理端仲介詳情：機構資料與證照；台灣仲介才有機構紀錄，且雇主／需求單／案件限該仲介', async () => {
  const directory = await read('../src/components/HrAgencyDirectory.jsx');
  assert.match(directory, /<HrAgencyProfile key=\{`profile-\$\{selected\.id\}`\} agencyId=\{selected\.id\} \/>/);
  assert.match(directory, /selected\.agency_type === 'taiwan' && <button[\s\S]*?>機構紀錄<\/button>/);
  assert.match(directory, /tool === 'records' && selected\.agency_type === 'taiwan'/);
  assert.match(directory, /const isAdmin = data\.role === 'admin'/);
  assert.equal((directory.match(/\{isAdmin && /g) || []).length, 4, '按鈕與三個面板都只給系統管理者');
  assert.match(directory, /tool === 'followups' && selected\.agency_type === 'philippines' && <HrWelfareFollowups key=\{`followups-\$\{selected\.id\}`\} agencyId=\{selected\.id\} \/>/, '福利追蹤只對菲律賓仲介');
  assert.match(directory, /Number\(item\.agency_id\) === Number\(selected\.id\)/, '只列出該仲介的雇主');
  assert.match(directory, /agencyId=\{selected\.id\}/);
});

test('管理端工作者列表：只有系統管理員看得到「操作紀錄」與「打包下載已核准文件」', async () => {
  const admin = await read('../src/components/HrManagement.jsx');
  assert.match(admin, /showLog=\{data\.role==='admin'\?setLogWorker:undefined\}/);
  assert.match(admin, /const toolButtons=row=>showLog&&<>/, '沒有 showLog（非管理員）就不顯示');
  assert.equal((admin.match(/\{toolButtons\(row\)\}/g) || []).length, 2, '桌面表格與手機清單各一個');
  assert.match(admin, /<HrWorkerDocumentsZipLink workerId=\{row\.id\}/);
  assert.match(admin, /<HrWorkerActivityLog workerId=\{worker\.id\}\/>/);
  assert.match(admin, /event\.key==='Escape'\)close\(\)/, '操作紀錄視窗可用 Esc 關閉');
});

test('系統管理員兩個仲介工作區獨立且代辦紀錄可選指定機構', async () => {
  const workspace = await read('../src/components/HrAdminAgencyWorkspace.jsx');
  assert.match(workspace, /type = 'taiwan'/);
  assert.match(workspace, /type = 'taiwan'/);
  assert.match(workspace, /系統管理員代辦中/);
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /<HrAgencyAuditLog key=\{scopedKey\('audit'\)\} agencyId=\{scopedAgencyId\} \/>/);
  assert.match(workspace, /mode="admin"[\s\S]*?agencyId=\{agency\.id\}/);

  const management = await read('../src/components/HrManagement.jsx');
  assert.match(management, /<HrAdminAgencyWorkspace data=\{data\} type="taiwan"\/>/);
  assert.match(management, /<HrAdminAgencyWorkspace data=\{data\} type="philippines"\/>/);

  const audit = await read('../src/components/HrAgencyAuditLog.jsx');
  assert.match(audit, /系統管理員代辦/);
  // 第二輪第 14 項：代辦標記的判斷收斂到共用正規化（hr-activity-log-shared）。
  const shared = await read('../src/lib/hr-activity-log-shared.js');
  assert.match(shared, /row\.actor_is_system_admin/);
});

test('新增的畫面文字都有英文與菲律賓語', async () => {
  const dictionary = await read('../src/lib/hr-translations.jsx');
  assert.ok(dictionary.includes('"機構資料與證照": "Agency profile and certificates"'));
  assert.ok(dictionary.includes('"機構紀錄": "Agency records"'));
  assert.ok(dictionary.includes('"操作紀錄": "Activity log"') || dictionary.includes("'操作紀錄': 'Activity log'"));
  assert.ok(dictionary.includes('"在台工作者追蹤紀錄": "Deployed worker follow-ups"'));
  for (const english of ['Agency profile and certificates', 'Agency records', 'Activity log', 'Deployed worker follow-ups']) assert.ok(TL_DICTIONARY[english], `缺菲律賓語：${english}`);
});

test('福利追蹤：系統管理員要指定菲律賓仲介（agencyId），伺服器確認該仲介存在且是菲律賓仲介', async () => {
  const { canAdminFollowups, canUseFollowups, requestedAgencyId } = await import('../src/lib/hr-welfare-followups.js');
  assert.equal(canAdminFollowups({ role: 'admin' }), true);
  for (const principal of [null, undefined, {}, { role: 'agency', agency_type: 'philippines', agency_id: 1 }, { role: 'employer' }, { role: 'worker' }, { role: 'training_center' }]) {
    assert.equal(canAdminFollowups(principal), false, JSON.stringify(principal));
  }
  assert.equal(canUseFollowups({ role: 'admin' }), false, '仲介本人的判斷不變：管理員走另一條路徑');
  assert.equal(canUseFollowups({ role: 'agency', agency_type: 'philippines', agency_id: 3 }), true);
  for (const bad of [null, undefined, '', 0, -1, 1.5, 'abc', '1;DROP', NaN, {}, []]) assert.equal(requestedAgencyId(bad), null, String(bad));
  assert.equal(requestedAgencyId('12'), 12);
  assert.equal(requestedAgencyId(7), 7);

  const route = await read('../src/app/api/hr/welfare-followups/route.js');
  assert.match(route, /AND agency_type='philippines'/);
  assert.match(route, /fail\('agency_required', 400\)/);
  assert.match(route, /fail\('agency_not_found', 404\)/);
  assert.match(route, /recordAdminAction\(\{ principal, session, action: '新增', type: 'welfare-followup'/, '管理員代為新增要留稽核紀錄');
  assert.match(route, /WHERE w\.id=\$2 AND w\.agency_id=\$1/, '工作者必須屬於該仲介');
});

test('福利追蹤畫面：元件可指定仲介；管理端只對菲律賓仲介顯示', async () => {
  const component = await read('../src/components/HrWelfareFollowups.jsx');
  assert.match(component, /HrWelfareFollowups\(\{ agencyId = null \}\)/);
  assert.match(component, /JSON\.stringify\(agencyId \? \{ \.\.\.form, agencyId \} : form\)/);
  assert.match(component, /quarter=\$\{quarter\}\$\{agencyQuery \? `&\$\{agencyQuery\}` : ''\}/);
  const directory = await read('../src/components/HrAgencyDirectory.jsx');
  assert.match(directory, /selected\.agency_type === 'philippines' && <button[\s\S]*?>在台工作者追蹤紀錄<\/button>/);
});

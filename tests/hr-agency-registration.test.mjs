import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { normalizeRequestInfo, readRequestInfo, REQUEST_INFO_ERRORS } from '../src/lib/hr-member-request-info.js';
import { REGISTRATION_EN } from '../src/lib/hr-translations-registration.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('工作者申請必填電話供審核比對、雇主選填、訓練中心不需要（第四輪第 8 項）', () => {
  assert.equal(normalizeRequestInfo('worker', 'philippines', {}).error, 'phone_required');
  assert.equal(normalizeRequestInfo('worker', 'philippines', { phone: 'x' }).error, 'phone_invalid');
  assert.deepEqual(normalizeRequestInfo('worker', 'philippines', { phone: '0917 123 4567' }),
    { value: { phone: '0917 123 4567', newAgency: null } });
  assert.deepEqual(normalizeRequestInfo('employer', 'taiwan', {}), { value: null });
  assert.deepEqual(normalizeRequestInfo('employer', 'taiwan', { phone: '02-2345-6789' }),
    { value: { phone: '02-2345-6789', newAgency: null } });
  assert.deepEqual(normalizeRequestInfo('training_center', 'taiwan', { phone: 'x' }), { value: null });
});

test('仲介申請一定要有聯絡電話，格式要正確', () => {
  assert.equal(normalizeRequestInfo('agency', 'taiwan', {}).error, 'phone_required');
  assert.equal(normalizeRequestInfo('agency', 'taiwan', { phone: 'abc' }).error, 'phone_invalid');
  assert.deepEqual(normalizeRequestInfo('agency', 'taiwan', { phone: ' 02-2345-6789 ' }), { value: { phone: '02-2345-6789', newAgency: null } });
});

test('新增台灣仲介公司：公司名稱、8 碼統編、許可證字號都要有', () => {
  const ok = { phone: '0912345678', newAgency: { name: ' 克雷迅人力 ', businessId: '12345678', licenseNo: 'A1234567' } };
  assert.deepEqual(normalizeRequestInfo('agency', 'taiwan', ok).value.newAgency, { name: '克雷迅人力', agencyType: 'taiwan', businessId: '12345678', licenseNo: 'A1234567' });
  assert.equal(normalizeRequestInfo('agency', 'taiwan', { ...ok, newAgency: { ...ok.newAgency, name: '' } }).error, 'agency_name_required');
  assert.equal(normalizeRequestInfo('agency', 'taiwan', { ...ok, newAgency: { ...ok.newAgency, businessId: '1234' } }).error, 'business_id_invalid');
  assert.equal(normalizeRequestInfo('agency', 'taiwan', { ...ok, newAgency: { ...ok.newAgency, licenseNo: '' } }).error, 'license_required');
});

test('新增菲律賓仲介公司：登記編號選填，不套用 8 碼統編規則', () => {
  const input = { phone: '+63 917 000 0000', newAgency: { name: 'Manila Agency', businessId: '', licenseNo: 'DMW-001' } };
  assert.equal(normalizeRequestInfo('agency', 'philippines', input).value.newAgency.agencyType, 'philippines');
});

test('readRequestInfo 容忍字串、物件與壞資料', () => {
  assert.equal(readRequestInfo(null), null);
  assert.equal(readRequestInfo('not json'), null);
  assert.equal(readRequestInfo(JSON.stringify({ phone: '1', newAgency: null })).phone, '1');
});

test('每個錯誤訊息與畫面新增的文字都有英文', () => {
  for (const message of Object.values(REQUEST_INFO_ERRORS)) assert.ok(REGISTRATION_EN[message], message);
  for (const key of ['台灣仲介（台灣仲介公司員工）', '菲律賓仲介（菲律賓仲介公司員工）', '找不到我的公司？申請新增仲介公司', '聯絡電話', '仲介許可證字號', '補充或修正聯絡資料', '申請人填寫的資料']) assert.ok(REGISTRATION_EN[key], key);
});

test('註冊表單：台灣／菲律賓仲介是兩個獨立選項，不再有「仲介類型」下拉', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes('value="agency-taiwan"') && portal.includes('value="agency-philippines"'));
  assert.ok(!portal.includes('<label>仲介類型'));
  assert.ok(portal.includes('找不到我的公司？申請新增仲介公司'));
  assert.ok(portal.includes('REVIEW_ETA_NOTE'));
});

test('今天要推與工作摘要合併成一個分頁', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(!portal.includes("['home','工作摘要'"));
  assert.ok(!portal.includes("activeWorkspaceTab==='home'"));
  assert.match(portal, /activeWorkspaceTab==='start'&&data\.role==='worker'[^]*?<MemberRoleHome[^]*?<HrWorkerHomeCards/);
  // 雇主三併一：摘要卡（需求媒合進度＋下一步提示）＋下方需求清單，不再另疊下一步卡
  assert.match(portal, /activeWorkspaceTab==='matching'&&data\.role==='employer'&&!isEmployerSubPage&&<><MemberRoleHome/);
  assert.ok(!/data\.role==='employer'[^]*?<WorkspaceStart/.test(portal.split("activeWorkspaceTab==='matching'")[1] || ''), '雇主不再另疊下一步卡');
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /activeTab === 'start' &&[\s\S]*?<HrAgencyToday/);
});

test('核准時可依申請資料建立仲介公司，申請人成為仲介管理者', async () => {
  const route = await read('../src/app/api/hr/route.js');
  assert.ok(route.includes('createAgencyFromRequest'));
  assert.ok(route.includes("UPDATE hr_members SET admin_scope='agency'"));
  const request = await read('../src/app/api/hr/member-request/route.js');
  assert.ok(request.includes('normalizeRequestInfo'));
});

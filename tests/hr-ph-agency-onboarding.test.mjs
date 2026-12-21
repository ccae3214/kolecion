import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { agencyProfileMissing } from '../src/lib/hr-agency-profile.js';
import { workspaceTasks } from '../src/lib/hr-workflow.js';
import { TOURS, ONBOARDING_TOURS } from '../src/lib/hr-onboarding.js';
import { PH_ONBOARDING_EN } from '../src/lib/hr-translations-ph-onboarding.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('機構資料缺什麼：聯絡人、電話、證書', () => {
  assert.deepEqual(agencyProfileMissing(null), []);
  assert.deepEqual(agencyProfileMissing({ profile: { contact_person: '', phone: '' }, certificates: [] }), ['contactPerson', 'phone', 'certificate']);
  assert.deepEqual(agencyProfileMissing({ profile: { contact_person: 'Ana', phone: '1' }, certificates: [{ id: 1 }] }), []);
});

test('工作起點：先補機構資料，菲律賓仲介再新增工作者，最後才是需求', () => {
  const base = { role: 'agency', agencyType: 'philippines', agencyId: 7, jobOrders: [], workers: [] };
  const profile = workspaceTasks({ ...base, agencyProfileGaps: ['phone', 'certificate'] });
  assert.equal(profile.tab, 'basic');
  assert.equal(profile.count, 2);
  assert.equal(profile.countLabel, '項資料待補');
  assert.equal(workspaceTasks({ ...base, agencyProfileGaps: [] }).tab, 'agencyEmployer');
  assert.equal(workspaceTasks({ ...base, agencyProfileGaps: [], workers: [{ id: 1, agency_id: 8 }] }).tab, 'agencyEmployer', '別家機構的工作者不算');
  assert.equal(workspaceTasks({ ...base, agencyProfileGaps: [], workers: [{ id: 1, agency_id: 7 }] }).tab, 'matching');
  assert.equal(workspaceTasks({ ...base, agencyType: 'taiwan', agencyProfileGaps: [] }).tab, 'matching', '台灣仲介不需要先新增工作者');
  assert.equal(workspaceTasks({ ...base, agencyProfileGaps: null, workers: [{ id: 1, agency_id: 7 }] }).tab, 'matching', '讀不到機構資料時不擋路');
});

test('菲律賓仲介有自己的導覽，說明文件審核（在更多）與工作者分頁', () => {
  assert.ok(ONBOARDING_TOURS.includes('agency_philippines'));
  const steps = TOURS.agency_philippines;
  for (const step of steps) { assert.ok(step.title.zh && step.title.en); assert.ok(step.body.zh && step.body.en); }
  const docs = steps.find(step => step.target === '[data-tour="tab-more"]');
  assert.match(docs.body.zh, /核准文件/);
  assert.match(docs.body.zh, /退回補件/);
  assert.equal(steps.find(step => step.target === '[data-tour="tab-agencyEmployer"]').title.zh, '工作者');
});

test('每一句新文字都出現在原始碼裡且有英文', async () => {
  const sources = (await Promise.all([
    '../src/components/HrMemberPortal.jsx', '../src/lib/hr-workflow.js',
  ].map(read))).join('\n');
  for (const [zh, en] of Object.entries(PH_ONBOARDING_EN)) {
    assert.ok(sources.includes(zh), `原始碼找不到：${zh}`);
    assert.match(en, /[A-Za-z]/, zh);
  }
  const dictionary = await read('../src/lib/hr-translations.jsx');
  assert.match(dictionary, /PH_ONBOARDING_EN\[trimmed\]/);
});

test('註冊畫面：申請類型寫明台灣仲介／菲律賓仲介是誰，審核一律寫管理者', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /<option value="agency-philippines">菲律賓仲介（菲律賓仲介公司員工）/);
  assert.match(portal, /<option value="agency-taiwan">台灣仲介（台灣仲介公司員工）/);
  assert.match(portal, /className="application-form-hint"/);
  assert.doesNotMatch(portal, /送交所選仲介確認/);
  assert.match(portal, /isPhilippinesOperator \? '工作者'/);
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /agencyEmployer: isTaiwan \? \['雇主', Building2\] : \['工作者', UsersRound\]/); // 第二輪16：分頁名與成員端一致
  assert.match(portal, /tourId=\{isPhilippinesOperator\?'agency_philippines':data\.role\}/);
});

test('畫面用詞統一為「工作者」（程式註解與舊版 LINE 指令除外）', async () => {
  for (const path of ['../src/components/HrMemberPortal.jsx', '../src/components/HrNextSteps.jsx', '../src/components/HrTrainingCenterWorkspace.jsx', '../src/lib/hr-workflow.js']) {
    const code = (await read(path)).split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
    assert.doesNotMatch(code, new RegExp('工' + '人'), path);
  }
});


test('會員搜尋仍可用舊稱「工人」找到工作者（搜尋別名不是畫面用詞）', async () => {
  const source = await read('../src/components/HrManagement.jsx');
  const line = source.split('\n').find(text => text.startsWith('const MEMBER_ROLE_SEARCH_ALIASES'));
  assert.ok(line, 'MEMBER_ROLE_SEARCH_ALIASES 不見了');
  assert.match(line, new RegExp("worker: '[^']*" + '工' + '人' + "[^']*工作者"));
});

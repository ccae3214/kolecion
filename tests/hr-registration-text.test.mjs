import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { REGISTRATION_EN } from '../src/lib/hr-translations-registration.js';
import { TOURS } from '../src/lib/hr-onboarding.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('每一句新增的中文都真的出現在畫面原始碼裡，且有英文', async () => {
  const sources = (await Promise.all([
    '../src/app/hr/login/page.jsx', '../src/lib/hr-login-copy.js', '../src/components/HrMemberPortal.jsx',
    // 管理者審核畫面與伺服器回傳的錯誤訊息也走同一份英文對照。
    '../src/components/HrManagement.jsx', '../src/lib/hr-member-request-info.js', '../src/app/api/hr/route.js',
  ].map(read))).join('\n');
  for (const [zh, en] of Object.entries(REGISTRATION_EN)) {
    assert.ok(sources.includes(zh), `畫面上找不到：${zh}`);
    assert.match(en, /[A-Za-z]/);
  }
});

test('translateHrText 已接上註冊文字對照', async () => {
  const source = await read('../src/lib/hr-translations.jsx');
  assert.match(source, /from '@\/lib\/hr-translations-registration'/);
  assert.match(source, /REGISTRATION_EN\[trimmed\]/);
});

test('註冊模式也顯示 Google 按鈕', async () => {
  const login = await read('../src/app/hr/login/page.jsx');
  assert.match(login, /\{!forgotMode && providers\.google && <button/);
  assert.doesNotMatch(login, /!registerMode && providers\.google/);
});

test('雇主導覽包含文件與更多（雇主資料在更多），且每步都有中英文', () => {
  const steps = TOURS.employer;
  for (const target of ['tab-documents', 'tab-more']) {
    const step = steps.find(item => item.target === `[data-tour="${target}"]`);
    assert.ok(step, `缺少 ${target}`);
    assert.equal(step.optional, true);
  }
  for (const step of steps) {
    assert.ok(step.title.zh && step.title.en && step.body.zh && step.body.en);
  }
});

test('需求單發文日提示在建立與編輯表單都有，被照顧人說明已更新', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.equal(((portal + tabs).match(/還沒拿到核准函可先留空，拿到後請立刻補上/g) || []).length, 2);
  const fields = await read('../src/components/HrEmployerFields.jsx');
  assert.match(fields, /只供工作者了解被照顧者的身體狀況，以及所屬仲介辦理案件使用/);
});

test('Google 註冊的等待審核頁不會說會收到 LINE 通知', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /actor\.hasLine/);
  const page = await read('../src/app/hr/page.jsx');
  assert.match(page, /hasLine: Boolean\(session\.user\.lineUserId\)/);
});

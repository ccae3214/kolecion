import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('LINE 註冊連結帶語言，網頁依連結語言顯示', () => {
  assert.match(read('src/lib/hr-line-bot.js'), /new URLSearchParams\(isNewMember \? \{ register: '1', lang: language \} : \{ lang: language \}\)/);
  assert.match(read('src/context/LanguageContext.jsx'), /get\('lang'\)/);
});

test('一般登入頁有註冊入口', () => {
  assert.match(read('src/app/hr/login/page.jsx'), /!registerMode && <p className=\{styles\.registerHint\}>第一次使用？<a href="\/hr\/login\?register=1">/);
});

test('申請表：沒選仲介時按送出會提示並聚焦，不停用按鈕', () => {
  const source = read('src/components/HrMemberPortal.jsx');
  assert.match(source, /if \(needsAgency && !proposesNew && !requestedAgencyId\) \{ setAgencyMissing\(true\); agencySelectRef\.current\?\.focus\(\); return; \}/);
  assert.match(source, /<button data-tour="apply-submit" className="application-form-submit" disabled=\{requesting\}>/);
  assert.match(source, /role="alert" className="application-form-error">請選擇所屬仲介/);
});

test('審核中畫面說明通知方式，重新確認有回饋', () => {
  const source = read('src/components/HrMemberPortal.jsx');
  assert.match(source, /核准後會透過 LINE 通知你/);
  assert.match(source, /reviewCheck\.state==='checking'\?'確認中…'/);
  assert.match(source, /仍在審核中，剛剛已確認。/);
  assert.match(source, /無法確認審核狀態，請稍後再試。/);
});

test('核准通知說「會員申請已核准」並附工作區連結（三種語言）', () => {
  const source = read('src/lib/hr-line-bot.js');
  const block = source.slice(source.indexOf('function memberApprovedMessage'), source.indexOf('export async function notifyMemberApproved'));
  assert.doesNotMatch(block, /通過審核|passed review|Pumasa na/);
  for (const text of ['會員申請已核准', 'membership application has been approved', 'Naaprubahan na ang iyong aplikasyon']) assert.ok(block.includes(text), text);
  assert.equal((block.match(/\$\{workspaceUrl\}/g) || []).length, 3);
});

test('導覽語言步驟提到三種語言', () => {
  assert.match(read('src/lib/hr-onboarding.js'), /Chinese, English and Filipino/);
});

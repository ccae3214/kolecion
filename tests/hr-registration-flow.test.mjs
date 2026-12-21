import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('LINE 註冊連結帶語言，網頁依連結語言顯示', () => {
  assert.match(read('src/lib/hr-line-bot.js'), /new URLSearchParams\(isNewMember \? \{ register: '1', lang: language \} : \{ lang: language \}\)/);
  assert.match(read('src/context/LanguageContext.jsx'), /get\('lang'\)/);
});

test('一般登入頁有註冊入口', () => {
  // 文案三語化後在 hr-login-copy.js；登入頁（非註冊、非忘記密碼模式）仍顯示註冊入口。
  assert.match(read('src/app/hr/login/page.jsx'), /!registerMode && !forgotMode && <p className=\{styles\.registerHint\}>\{text\.firstTime\}<a href="\/hr\/login\?register=1">\{text\.registerLink\}/);
  assert.match(read('src/lib/hr-login-copy.js'), /firstTime: '第一次使用？'/);
});

test('申請表：沒選仲介時按送出會提示並聚焦，不停用按鈕', () => {
  const source = read('src/components/HrMemberPortal.jsx');
  assert.match(source, /if \(needsAgency && !proposesNew && !requestedAgencyId\) \{ setAgencyMissing\(true\); agencySelectRef\.current\?\.focus\(\); return; \}/);
  assert.match(source, /<button data-tour="apply-submit" className="application-form-submit" disabled=\{requesting\}>/);
  assert.match(source, /role="alert" className="application-form-error">請選擇所屬仲介/);
});

test('審核中畫面說明通知方式，重新確認有回饋', () => {
  const source = read('src/components/HrMemberPortal.jsx');
  assert.match(source, /核准後會透過 Kolecion APP 推播與站內通知提醒你/);
  assert.match(source, /reviewCheck\.state==='checking'\?'確認中…'/);
  assert.match(source, /仍在審核中，剛剛已確認。/);
  assert.match(source, /無法確認審核狀態，請稍後再試。/);
});

test('核准通知說「會員申請已核准」並附工作區連結（三種語言，走 APP 收件匣＋推播）', () => {
  const source = read('src/lib/hr-member-notices.js');
  const block = source.slice(source.indexOf('export function memberApprovedEmailText'), source.indexOf('export async function notifyMemberApproved'));
  for (const text of ['會員申請已核准', 'membership application has been approved', 'Naaprubahan na ang iyong aplikasyon']) assert.ok(block.includes(text), text);
  assert.ok(block.includes('Kolecion APP'));
  assert.doesNotMatch(read('src/lib/hr-line-bot.js'), /notifyMemberApproved|pushLineMessage/);
});

test('導覽語言步驟提到三種語言', () => {
  assert.match(read('src/lib/hr-onboarding.js'), /Chinese, English and Filipino/);
});

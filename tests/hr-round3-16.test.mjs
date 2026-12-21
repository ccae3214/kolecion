// 第三輪改善第 16 項：登入頁補齊（三語化、忘記密碼自助重設、inline 錯誤、更新過時文案）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  RESET_MIN_PASSWORD_LENGTH, RESET_RATE_LIMITS, RESET_TOKEN_TTL_MS,
  decideResetRequest, hashResetRequestKey, hashResetToken, isResetRateLimited, isResetToken,
  newResetToken, passwordResetEmail, passwordResetNoticeEmail, resetTokenState, validateNewPassword,
} from '../src/lib/hr-password-reset-core.js';
import { LOGIN_COPY, languageFromBrowser } from '../src/lib/hr-login-copy.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- token：高熵、只存 hash、效期、一次性 ----

test('token 是 32 bytes 隨機 base64url，hash 不等於原文且穩定', () => {
  const token = newResetToken();
  assert.equal(isResetToken(token), true);
  assert.equal(token.length, 43);
  assert.notEqual(newResetToken(), token);
  const hash = hashResetToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(hashResetToken(token), hash);
  assert.notEqual(hashResetToken(newResetToken()), hash);
  assert.equal(isResetToken(''), false);
  assert.equal(isResetToken(null), false);
  assert.equal(isResetToken(token + 'x'), false);
  assert.equal(isResetToken('../../etc/passwd'), false);
});

test('token 效期 1 小時：未過期 valid、過期 expired、用過 used、不存在 invalid', () => {
  assert.equal(RESET_TOKEN_TTL_MS, 60 * 60 * 1000);
  const now = 1_000_000_000;
  assert.equal(resetTokenState({ expires_at: new Date(now + 1000), used_at: null }, now), 'valid');
  assert.equal(resetTokenState({ expires_at: new Date(now - 1), used_at: null }, now), 'expired');
  assert.equal(resetTokenState({ expires_at: new Date(now), used_at: null }, now), 'expired');
  // 用過的 token 即使還沒過期也不能再用（一次性）。
  assert.equal(resetTokenState({ expires_at: new Date(now + 1000), used_at: new Date(now) }, now), 'used');
  assert.equal(resetTokenState(null, now), 'invalid');
  assert.equal(resetTokenState({ expires_at: 'not-a-date', used_at: null }, now), 'expired');
});

// ---- 防帳號枚舉與資格判定 ----

const member = overrides => ({
  id: 1, email: 'a@example.com', password_hash: 'scrypt$x$y', role: 'worker',
  admin_scope: 'none', active: true, deleted_at: null, ...overrides,
});

test('有密碼的一般會員寄重設信；不存在／停用／已刪除不寄', () => {
  assert.equal(decideResetRequest({ member: member(), email: 'a@example.com' }).action, 'send-reset');
  assert.equal(decideResetRequest({ member: null, email: 'a@example.com' }).action, 'none');
  assert.equal(decideResetRequest({ member: member({ active: false }), email: 'a@example.com' }).action, 'none');
  assert.equal(decideResetRequest({ member: member({ deleted_at: new Date() }), email: 'a@example.com' }).action, 'none');
  assert.equal(decideResetRequest({ member: member(), email: '' }).action, 'none');
});

test('管理員／環境變數帳號不走自助重設；仲介管理者（agency scope）是一般會員可重設', () => {
  assert.equal(decideResetRequest({ member: member(), email: 'boss@example.com', adminEmails: ['Boss@Example.com'] }).action, 'none');
  assert.equal(decideResetRequest({ member: member({ role: 'system_admin' }), email: 'a@example.com' }).action, 'none');
  assert.equal(decideResetRequest({ member: member({ admin_scope: 'system' }), email: 'a@example.com' }).action, 'none');
  assert.equal(decideResetRequest({ member: member({ role: 'agency', admin_scope: 'agency' }), email: 'a@example.com' }).action, 'send-reset');
});

test('LINE／Google 無密碼帳號寄說明信（不含 token），不寄重設連結', () => {
  assert.equal(decideResetRequest({ member: member({ password_hash: null }), email: 'a@example.com' }).action, 'send-notice');
  for (const lang of ['zh', 'en', 'tl']) {
    const mail = passwordResetNoticeEmail({ lang, loginUrl: 'https://kolecion.cc/hr/login' });
    assert.ok(mail.subject && mail.body && mail.actionLabel, lang);
    assert.doesNotMatch(mail.body, /token=/);
  }
});

test('申請 API 對外一律同一份成功回應，不洩漏 outcome', async () => {
  const route = await read('../src/app/api/hr/password-reset/request/route.js');
  assert.match(route, /NextResponse\.json\(\{ ok: true \}/);
  assert.doesNotMatch(route, /json\(\{[^}]*outcome/);
  // 同源檢查與不記 Email／token 的 log。
  assert.match(route, /requestIsSameOrigin/);
  assert.doesNotMatch(route, /console\.(log|error)\([^\n)]*\bemail\b/);
});

// ---- rate limit ----

test('rate limit：同 Email 每小時 3 次、同 IP 每小時 10 次，視窗外不計', () => {
  const now = 10_000_000_000;
  const hour = 60 * 60 * 1000;
  assert.equal(isResetRateLimited([now - 1, now - 2], now, RESET_RATE_LIMITS.perEmail), false);
  assert.equal(isResetRateLimited([now - 1, now - 2, now - 3], now, RESET_RATE_LIMITS.perEmail), true);
  assert.equal(isResetRateLimited([now - hour - 1, now - hour - 2, now - hour - 3], now, RESET_RATE_LIMITS.perEmail), false);
  const ten = Array.from({ length: 10 }, (_, i) => now - i - 1);
  assert.equal(isResetRateLimited(ten, now, RESET_RATE_LIMITS.perIp), true);
  assert.equal(isResetRateLimited(ten.slice(1), now, RESET_RATE_LIMITS.perIp), false);
  assert.equal(isResetRateLimited([], now, RESET_RATE_LIMITS.perEmail), false);
  assert.equal(isResetRateLimited(null, now, RESET_RATE_LIMITS.perEmail), false);
});

test('申請紀錄只存雜湊：Email／IP 原文不進資料庫', () => {
  const hash = hashResetRequestKey('email', 'a@example.com');
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, hashResetRequestKey('ip', 'a@example.com'));
});

// ---- 新密碼規則 ----

test('新密碼沿用既有規則至少 10 字元，兩次不一致擋下', () => {
  assert.equal(RESET_MIN_PASSWORD_LENGTH, 10);
  assert.equal(validateNewPassword('123456789', '123456789'), 'too-short');
  assert.equal(validateNewPassword('1234567890', '1234567890'), null);
  assert.equal(validateNewPassword('1234567890', '0987654321'), 'mismatch');
  assert.equal(validateNewPassword('x'.repeat(300), 'x'.repeat(300)), 'too-long');
  assert.equal(validateNewPassword('', ''), 'too-short');
});

// ---- 重設信三語 ----

test('重設信三語齊全，含效期與「不是你申請就忽略」', () => {
  const url = 'https://kolecion.cc/hr/reset-password?token=abc';
  for (const lang of ['zh', 'en', 'tl']) {
    const mail = passwordResetEmail({ lang, resetUrl: url });
    assert.ok(mail.subject && mail.actionLabel, lang);
    assert.match(mail.body, /60/);
    assert.equal(mail.actionUrl, url);
  }
  assert.match(passwordResetEmail({ lang: 'zh', resetUrl: url }).body, /忽略/);
  assert.match(passwordResetEmail({ lang: 'en', resetUrl: url }).body, /ignore/i);
  assert.match(passwordResetEmail({ lang: 'tl', resetUrl: url }).body, /huwag pansinin/i);
  // 不支援的語言退回中文，不會寄出空白信。
  assert.equal(passwordResetEmail({ lang: 'fr', resetUrl: url }).subject, passwordResetEmail({ lang: 'zh', resetUrl: url }).subject);
});

// ---- store 的安全不變量（原始碼檢查） ----

test('store：只存 token hash、新申請使舊 token 失效、成功後全部失效、記操作紀錄不記 token', async () => {
  const store = await read('../src/lib/hr-password-reset-store.js');
  assert.match(store, /hashResetToken\(token\)/);
  assert.doesNotMatch(store, /INSERT INTO hr_password_reset_tokens\([^)]*\) VALUES\(\$1,\$2,\$3\)',\s*\[member\.id, token/);
  // 新申請與重設成功都把未使用的 token 標記失效。
  assert.equal((store.match(/UPDATE hr_password_reset_tokens SET used_at=NOW\(\) WHERE member_id=\$1 AND used_at IS NULL/g) || []).length, 2);
  assert.match(store, /recordPasswordResetLog/);
  assert.match(store, /clearLoginFailures/);
  // token／密碼不進 log。
  assert.doesNotMatch(store, /console\.(log|error)\([^\n)]*\b(token|password)\b/);
});

// ---- 登入頁三語、inline 錯誤、過時文案 ----

test('登入文案三語欄位一致且非空', () => {
  const keys = Object.keys(LOGIN_COPY.zh).sort();
  for (const lang of ['en', 'tl']) assert.deepEqual(Object.keys(LOGIN_COPY[lang]).sort(), keys, lang);
  for (const lang of ['zh', 'en', 'tl']) {
    for (const [key, value] of Object.entries(LOGIN_COPY[lang])) {
      if (Array.isArray(value)) assert.equal(value.length, 3, `${lang}.${key}`);
      else assert.ok(typeof value === 'string' && value.trim(), `${lang}.${key}`);
    }
  }
});

test('品牌文案更新：APP 推播／收件匣，不再寫 LINE 通知', () => {
  assert.match(LOGIN_COPY.zh.featureNotify, /APP 推播/);
  assert.match(LOGIN_COPY.zh.featureNotify, /收件匣/);
  assert.doesNotMatch(LOGIN_COPY.zh.featureNotify, /LINE 通知/);
  assert.match(LOGIN_COPY.en.featureNotify, /push/i);
  assert.match(LOGIN_COPY.tl.featureNotify, /push/i);
});

test('瀏覽器語言預設：中文→zh、菲律賓語→tl、其他→en', () => {
  assert.equal(languageFromBrowser(['zh-TW', 'en']), 'zh');
  assert.equal(languageFromBrowser(['fil-PH', 'en']), 'tl');
  assert.equal(languageFromBrowser(['tl']), 'tl');
  assert.equal(languageFromBrowser(['en-US']), 'en');
  assert.equal(languageFromBrowser(['ja']), 'en');
  assert.equal(languageFromBrowser([]), 'zh');
});

test('登入頁：inline 錯誤不彈 modal、有忘記密碼入口、舊登入連結參數相容', async () => {
  const page = await read('../src/app/hr/login/page.jsx');
  assert.doesNotMatch(page, /loginErrorOpen|alertdialog|modalBackdrop/);
  assert.match(page, /role="alert" className=\{styles\.inlineError\}/);
  assert.match(page, /text\.loginFailed/);
  assert.match(page, /text\.forgotPassword/);
  assert.match(page, /\/api\/hr\/password-reset\/request/);
  // 既有連結相容：?register=1 與 ?error= 仍處理，LINE 交接流程未動。
  assert.match(page, /params\.get\('register'\) === '1'/);
  assert.match(page, /params\.get\('error'\)/);
  assert.match(page, /line-handoff/);
  assert.doesNotMatch(page, /LINE 通知/);
});

test('重設密碼頁存在且走 confirm API，token 不寫 log', async () => {
  const page = await read('../src/app/hr/reset-password/page.jsx');
  assert.match(page, /\/api\/hr\/password-reset\/confirm/);
  assert.match(page, /autoComplete="new-password"/);
  assert.doesNotMatch(page, /console\./);
  const route = await read('../src/app/api/hr/password-reset/confirm/route.js');
  assert.match(route, /requestIsSameOrigin/);
  assert.doesNotMatch(route, /console\.(log|error)\([^\n)]*\b(token|password)\b/);
});

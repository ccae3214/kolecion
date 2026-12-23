import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { adminEmailsFromEnv, configSummaryLines, validateConfig, HR_SWITCHES } from '../src/lib/hr-config.js';

// 盲點 16：緊急開關要傳得進正式容器、啟動印設定摘要（不印密鑰）、
// 關鍵設定缺失拒絕啟動，但不能誤殺正式環境既有設定。

const validKey = randomBytes(32).toString('base64');
// 模擬正式環境既有設定：該有的都有，選配功能可有可無。
const prodEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://user:pass@postgres:5432/db',
  NEXTAUTH_SECRET: 'prod-secret-value',
  HR_DOCUMENT_ENCRYPTION_KEY: validKey,
  NEXTAUTH_URL: 'https://kolecion.cc',
  APP_ORIGIN: 'https://kolecion.cc',
  ADMIN_EMAILS: 'boss@kolecion.cc',
  HR_ADMIN_LINE_USER_IDS: 'Uroot',
};

test('正式環境既有設定完整時不拒啟、無警告', () => {
  const { errors, warnings } = validateConfig(prodEnv);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('正式環境缺 NEXTAUTH_SECRET 拒啟；AUTH_SECRET 可替代', () => {
  const { errors } = validateConfig({ ...prodEnv, NEXTAUTH_SECRET: '' });
  assert.ok(errors.some(e => e.includes('NEXTAUTH_SECRET')));
  assert.deepEqual(validateConfig({ ...prodEnv, NEXTAUTH_SECRET: '', AUTH_SECRET: 'x' }).errors, []);
});

test('正式環境文件金鑰缺失或無效拒啟', () => {
  assert.ok(validateConfig({ ...prodEnv, HR_DOCUMENT_ENCRYPTION_KEY: '' }).errors.some(e => e.includes('HR_DOCUMENT_ENCRYPTION_KEY')));
  assert.ok(validateConfig({ ...prodEnv, HR_DOCUMENT_ENCRYPTION_KEY: 'not-32-bytes' }).errors.some(e => e.includes('HR_DOCUMENT_ENCRYPTION_KEY')));
});

test('DATABASE_URL 缺失一律拒啟，HR_CONFIG_STRICT=off 也不能放行', () => {
  assert.ok(validateConfig({ ...prodEnv, DATABASE_URL: '' }).errors.length > 0);
  assert.ok(validateConfig({ ...prodEnv, DATABASE_URL: '', HR_CONFIG_STRICT: 'off' }).errors.length > 0);
});

test('HR_CONFIG_STRICT=off 把關鍵缺失降級為警告（緊急逃生）', () => {
  const { errors, warnings } = validateConfig({ ...prodEnv, NEXTAUTH_SECRET: '', HR_DOCUMENT_ENCRYPTION_KEY: '', HR_CONFIG_STRICT: 'off' });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some(w => w.includes('NEXTAUTH_SECRET')));
  assert.ok(warnings.some(w => w.includes('HR_DOCUMENT_ENCRYPTION_KEY')));
});

test('非正式環境關鍵缺失只警告不拒啟', () => {
  const { errors, warnings } = validateConfig({ NODE_ENV: 'development', DATABASE_URL: 'postgres://x' });
  assert.deepEqual(errors, []);
  assert.ok(warnings.length >= 2);
});

test('ADMIN_EMAILS placeholder 被忽略並警告，不計為管理員', () => {
  assert.deepEqual(adminEmailsFromEnv({ ADMIN_EMAILS: 'admin@example.com', HR_ADMIN_EMAILS: 'Boss@Example.invalid' }), ['boss@example.invalid']);
  const { errors, warnings } = validateConfig({ ...prodEnv, ADMIN_EMAILS: 'admin@example.com' });
  assert.deepEqual(errors, []); // 還有 LINE root，不拒啟
  assert.ok(warnings.some(w => w.includes('admin@example.com')));
});

test('完全沒有環境管理員只警告（DB 可能有 system_admin）', () => {
  const { errors, warnings } = validateConfig({ ...prodEnv, ADMIN_EMAILS: '', HR_ADMIN_LINE_USER_IDS: '' });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some(w => w.includes('環境管理員')));
});

test('半套選配設定與開關值打錯會警告', () => {
  const { warnings } = validateConfig({
    ...prodEnv,
    LINE_LOGIN_CHANNEL_ID: '123', // 缺 secret
    HR_STARTUP_MIGRATIONS: 'OFF', // 大寫不會生效
    MAIL_TRANSPORT: 'resend', // 缺 RESEND_API_KEY
  });
  assert.ok(warnings.some(w => w.includes('LINE 登入')));
  assert.ok(warnings.some(w => w.includes('HR_STARTUP_MIGRATIONS=OFF')));
  assert.ok(warnings.some(w => w.includes('RESEND_API_KEY')));
});

test('設定摘要不含密鑰值、信箱與 LINE ID', () => {
  const text = configSummaryLines(prodEnv).join('\n');
  assert.ok(!text.includes('prod-secret-value'));
  assert.ok(!text.includes(validKey));
  assert.ok(!text.includes('boss@kolecion.cc'));
  assert.ok(!text.includes('Uroot'));
  assert.ok(!text.includes('postgres://'));
  assert.ok(text.includes('NEXTAUTH_SECRET 已設定'));
  assert.ok(text.includes('HR_STARTUP_MIGRATIONS=(預設)'));
});

test('docker-compose app 有傳入所有 HR 開關，且 ADMIN_EMAILS 無 placeholder 預設', () => {
  const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  const app = compose.split('\n  app:\n')[1].split('\n  accounting-bot:')[0];
  for (const name of Object.keys(HR_SWITCHES)) {
    assert.ok(app.includes(`- ${name}=`), `compose app 缺 ${name} pass-through`);
  }
  assert.ok(app.includes('- HR_OCR_TESSERACT_BIN='));
  assert.ok(!app.includes('ADMIN_EMAILS=${ADMIN_EMAILS:-admin@example.com}'));
  // 開關預設必須是空值（程式預設行為），不能在 compose 偷改預設。
  for (const name of ['HR_STARTUP_MIGRATIONS', 'HR_EXPIRY_REMINDERS', 'HR_DATA_RETENTION', 'HR_CONFIG_STRICT']) {
    assert.ok(app.includes(`- ${name}=\${${name}:-}`), `${name} 預設應為空值`);
  }
});

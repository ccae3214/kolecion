import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInterviewPayload, inboxText, interviewPushNotice } from '../src/lib/hr-inbox.js';
import { createInboxNotice, listInbox, markInboxRead } from '../src/lib/hr-inbox-store.js';
import { resetMigrationJobs } from '../src/lib/migrate-once.js';

const AT = '2027-01-05T06:00:00.000Z';

test('站內通知文字依語言組成，時間是台灣時間', () => {
  const payload = buildInterviewPayload({ interviewAt: AT, method: 'chat', location: '線上', note: '帶護照' });
  const zh = inboxText('interview', payload, 'zh');
  assert.match(zh.title, /面試通知/); assert.match(zh.body, /2027\/01\/05 14:00（台灣時間）/); assert.match(zh.body, /Kolecion 聊天室/); assert.match(zh.body, /備註：帶護照/);
  const en = inboxText('interview', payload, 'en');
  assert.match(en.title, /Interview notice/); assert.match(en.body, /Taiwan time/);
  assert.match(inboxText('interview', payload, 'tl').title, /interview/i);
  assert.equal(inboxText('unknown', payload, 'zh'), null);
  assert.equal(inboxText('interview', { interviewAt: 'bad' }, 'zh'), null);
});

test('網頁推播通知格式：kind=notice，點擊回到 /hr', () => {
  const notice = interviewPushNotice(buildInterviewPayload({ interviewAt: AT }), 'en');
  assert.equal(notice.kind, 'notice'); assert.equal(notice.url, '/hr'); assert.match(notice.body, /2027\/01\/05 14:00/);
});

test('收件匣資料庫操作只用登入者自己的會員 id', async () => {
  resetMigrationJobs();
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); if (/INSERT/.test(sql)) return { rows: [{ id: 9 }] }; if (/count\(\*\)/.test(sql)) return { rows: [{ n: 2 }] }; if (/UPDATE/.test(sql)) return { rowCount: 1 }; if (/SELECT/.test(sql)) return { rows: [{ id: 9, kind: 'interview', payload: {}, created_at: 'x', read_at: null }] }; return { rows: [] }; } };
  assert.equal(await createInboxNotice(db, 5, 'interview', { a: 1 }), 9);
  await assert.rejects(() => createInboxNotice(db, 5, 'bogus', {}));
  assert.deepEqual(await listInbox(db, 5), { items: [{ id: 9, kind: 'interview', payload: {}, created_at: 'x', read_at: null }], unread: 2 });
  assert.equal(await markInboxRead(db, 5, { id: 9 }), 1);
  const single = calls.filter(call => /UPDATE/.test(call.sql)).at(-1);
  assert.match(single.sql, /id=\$1 AND member_id=\$2/); assert.deepEqual(single.params, [9, 5]);
  assert.equal(await markInboxRead(db, 5, { id: 'x' }), 0);
  assert.deepEqual(await listInbox(db, 0), { items: [], unread: 0 });
});

test('API 路由：登入者自己的收件匣、改動需同源、會員 id 不接受前端傳入', () => {
  const route = readFileSync(new URL('../src/app/api/hr/inbox/route.js', import.meta.url), 'utf8');
  assert.match(route, /principal\?\.id/);
  assert.match(route, /requestIsSameOrigin/);
  assert.ok(!/body\.memberId|searchParams/.test(route));
});

test('鈴鐺接上收件匣，並在 migrations 登記', () => {
  assert.match(readFileSync(new URL('../src/components/HrReminders.jsx', import.meta.url), 'utf8'), /\/api\/hr\/inbox/);
  assert.match(readFileSync(new URL('../src/lib/hr-migrations.js', import.meta.url), 'utf8'), /\['inbox'/);
});

test('鈴鐺面板內有開啟手機推播的開關（沒開推播就收不到鎖屏通知）', () => {
  const reminders = readFileSync(new URL('../src/components/HrReminders.jsx', import.meta.url), 'utf8');
  assert.match(reminders, /import HrCallNotify from '@\/components\/HrCallNotify'/);
  assert.match(reminders, /<HrCallNotify \/>/);
  for (const hint of ['開啟手機推播後', 'Turn on phone push', 'Kapag naka-on ang push']) assert.ok(reminders.includes(hint), hint);
});

test('登入後有「開啟手機推播」提示卡：已允許的裝置自動補訂閱、可略過、三種語言', () => {
  const prompt = readFileSync(new URL('../src/components/HrPushPrompt.jsx', import.meta.url), 'utf8');
  assert.match(prompt, /<HrCallNotify onStatus=\{onStatus\} \/>/);
  assert.match(prompt, /hidden=\{!show\}/, 'HrCallNotify 一直掛著才能自動補訂閱，沒要顯示時只藏外框');
  assert.match(prompt, /!status\.subscribed/);
  assert.match(prompt, /localStorage/);
  for (const text of ['開啟手機推播', 'Turn on phone push', 'I-on ang push', '之後再說', 'Maybe later', 'Mamaya na lang']) assert.ok(prompt.includes(text), text);
  const portal = readFileSync(new URL('../src/components/HrMemberPortal.jsx', import.meta.url), 'utf8');
  assert.match(portal, /\['worker','employer','agency'\]\.includes\(data\.role\)&&<HrPushPrompt \/>/);
  assert.match(readFileSync(new URL('../src/components/HrCallNotify.jsx', import.meta.url), 'utf8'), /onStatus\?\.\(/);
});

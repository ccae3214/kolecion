import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInterviewPayload, interviewPushNotice } from '../src/lib/hr-inbox.js';
import { interviewChatBody, postInterviewChatNotices } from '../src/lib/hr-chat-notice.js';

const AT = '2027-01-05T06:00:00.000Z'; // 台灣 14:00
const payload = buildInterviewPayload({ interviewAt: AT, method: 'chat', location: '線上', note: '帶護照' });

test('聊天室面試通知：中文只有一份；英文／Filipino 附上中文，管理者在同一個聊天室看得懂', () => {
  const zh = interviewChatBody(payload, 'zh');
  assert.match(zh, /^📅 面試通知\n/); assert.match(zh, /2027\/01\/05 14:00（台灣時間）/); assert.ok(!zh.includes('———'));
  const en = interviewChatBody(payload, 'en');
  assert.match(en, /^📅 Interview notice\n/); assert.match(en, /Taiwan time/); assert.match(en, /\n\n———\n\n📅 面試通知\n/);
  const tl = interviewChatBody(payload, 'tl');
  assert.match(tl, /Abiso sa interview/); assert.match(tl, /面試通知/);
  assert.equal(interviewChatBody({ interviewAt: 'bad' }, 'en'), null);
  assert.ok(interviewChatBody(buildInterviewPayload({ interviewAt: AT, note: 'x'.repeat(900) }), 'en').length <= 3000);
});

const fakeRun = (languages = {}) => {
  const calls = [];
  const run = async (sql, params) => {
    calls.push({ sql, params });
    if (/preferred_language/.test(sql)) return languages[params[0]] ? [{ preferred_language: languages[params[0]] }] : [];
    if (/INSERT INTO hr_chat_rooms/.test(sql)) return [{ id: 40 + calls.filter(c => /INSERT INTO hr_chat_rooms/.test(c.sql)).length }];
    if (/SELECT display_name/.test(sql)) return [{ display_name: `工作者${params[0]}` }];
    if (/INSERT INTO hr_chat_messages/.test(sql)) return [{ id: 900 }];
    return [];
  };
  return { run, calls };
};
const sender = { key: 'member:1', memberId: 1, name: '系統管理者', role: 'admin' };

test('寫入「管理者 ↔ 工作者」私訊聊天室：房間、參與者、訊息、管理者已讀；回傳會員對應的聊天室', async () => {
  const { run, calls } = fakeRun({ Uzh: 'zh' });
  const rooms = await postInterviewChatNotices(run, { sender, payload, members: [{ id: 7, line_user_id: 'Uen', role: 'worker' }, { id: 8, line_user_id: 'Uzh', role: 'worker' }] });
  assert.deepEqual([...rooms], [[7, 41], [8, 42]]);
  const room = calls.filter(c => /INSERT INTO hr_chat_rooms/.test(c.sql));
  assert.deepEqual(room.map(c => c.params[0]), ['member:1|member:7', 'member:1|member:8'], '與聊天室私訊相同的 direct_key（兩個識別碼排序後相接）');
  const messages = calls.filter(c => /INSERT INTO hr_chat_messages/.test(c.sql));
  assert.deepEqual(messages.map(c => [c.params[0], c.params[1], c.params[2], c.params[3]]), [[41, 1, '系統管理者', 'admin'], [42, 1, '系統管理者', 'admin']]);
  assert.match(messages[0].params[4], /Interview notice[\s\S]*面試通知/, '工作者預設英文並附中文');
  assert.ok(!messages[1].params[4].includes('———'), 'LINE 語言設定為中文時只有中文');
  const participants = calls.find(c => /INSERT INTO hr_chat_participants/.test(c.sql));
  assert.deepEqual(participants.params, [41, 'member:1', 1, '系統管理者', 'member:7', 7, '工作者7']);
  assert.deepEqual(calls.filter(c => /INSERT INTO hr_chat_reads/.test(c.sql)).map(c => c.params), [['member:1', 41, 900], ['member:1', 42, 900]]);
});

test('環境變數管理員（沒有會員編號）也能發；失敗的收件人不影響其他人；不會寫給自己', async () => {
  const envAdmin = { key: 'admin:boss@example.com', memberId: null, name: 'Boss', role: 'admin' };
  const { run, calls } = fakeRun();
  const rooms = await postInterviewChatNotices(run, { sender: envAdmin, payload, members: [{ id: 7, role: 'worker' }] });
  assert.deepEqual([...rooms], [[7, 41]]);
  assert.equal(calls.find(c => /INSERT INTO hr_chat_messages/.test(c.sql)).params[1], null);
  assert.equal(calls.find(c => /INSERT INTO hr_chat_messages/.test(c.sql)).params[5], 'admin:boss@example.com', '要存 sender_key，管理員自己的氣泡才靠得了右');
  assert.equal(calls.find(c => /INSERT INTO hr_chat_participants/.test(c.sql)).params[2], null);

  let first = true;
  const flaky = async (sql, params) => { if (/INSERT INTO hr_chat_rooms/.test(sql) && first) { first = false; throw new Error('db'); } return fakeRun().run(sql, params); };
  const originalError = console.error; console.error = () => {};
  try { assert.deepEqual([...await postInterviewChatNotices(flaky, { sender, payload, members: [{ id: 7, role: 'worker' }, { id: 8, role: 'worker' }] })].map(([id]) => id), [8]); } finally { console.error = originalError; }
  assert.equal((await postInterviewChatNotices(fakeRun().run, { sender, payload, members: [{ id: 1, role: 'worker' }] })).size, 0, '收件人就是發送者本人時略過');
});

test('推播通知：有聊天室就點開直接進聊天室，沒有就回 /hr', () => {
  const withRoom = interviewPushNotice(payload, 'en', 41);
  assert.equal(withRoom.url, '/hr?chatRoom=41'); assert.equal(withRoom.roomId, 41);
  const without = interviewPushNotice(payload, 'en');
  assert.equal(without.url, '/hr'); assert.equal(without.roomId, 0);
});

test('管理者發面試通知的路由：先寫聊天室訊息再通知，聊天室失敗不影響通知', () => {
  const route = readFileSync(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
  const start = route.indexOf("body.type === 'worker-interview-notice'");
  const block = route.slice(start, route.indexOf("body.type === 'job-order-candidate-interview'", start));
  assert.ok(block.indexOf('postInterviewChatNotices(') > 0 && block.indexOf('postInterviewChatNotices(') < block.indexOf('notifyWorkerInterview('));
  assert.ok(block.includes("principal.role !== 'admin'"), '只有系統管理者可以發');
  assert.ok(/catch \(error\) \{ console\.error\('hr_interview_chat_failed'/.test(block));
  assert.ok(block.includes('chatRooms })'));
});

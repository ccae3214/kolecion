import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isNoticeRoom, noticeDirectKey, postNoticeToChat, NOTICE_SENDER } from '../src/lib/hr-chat-notices.js';
import { notifyAdminsOfMemberRequestInChat } from '../src/lib/hr-notifications.js';
import { notifyWorkerInterview } from '../src/lib/hr-member-notices.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeRun({ duplicate = false } = {}) {
  const calls = [];
  const run = async (sql, params) => {
    calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    if (/INSERT INTO hr_chat_rooms/.test(sql)) return [{ id: 7 }];
    if (/SELECT 1 FROM hr_chat_messages/.test(sql)) return duplicate ? [{ '?column?': 1 }] : [];
    if (/INSERT INTO hr_chat_messages/.test(sql)) return [{ id: 99 }];
    return [];
  };
  return { run, calls };
}

test('系統通知聊天室：每位會員一間，用本人的 direct 聊天室實作', () => {
  assert.equal(noticeDirectKey(12), 'notice:member:12');
  assert.ok(isNoticeRoom({ room_type: 'direct', direct_key: 'notice:member:12' }));
  assert.ok(!isNoticeRoom({ room_type: 'direct', direct_key: 'member:1:member:2' }));
  assert.ok(!isNoticeRoom({ room_type: 'agency', direct_key: null }));
});

test('寫入系統通知：建立房間、加入本人為參與者、寫一則 system 訊息', async () => {
  const { run, calls } = fakeRun();
  const result = await postNoticeToChat(run, 12, '  你的面試時間已安排。  ');
  assert.deepEqual(result, { roomId: 7, messageId: 99 });
  assert.equal(calls[0].params[0], 'notice:member:12');
  assert.ok(calls.some(call => /INSERT INTO hr_chat_participants/.test(call.sql) && call.params[1] === 'member:12' && call.params[2] === 12));
  const message = calls.find(call => /INSERT INTO hr_chat_messages/.test(call.sql));
  assert.deepEqual(message.params, [7, NOTICE_SENDER, '你的面試時間已安排。']);
  assert.match(message.sql, /VALUES\(\$1,NULL,\$2,'system',\$3\)/);
});

test('寫入系統通知：沒有內容或會員編號不正確就不寫；10 分鐘內相同內容不重複寫', async () => {
  assert.equal(await postNoticeToChat(fakeRun().run, 0, 'x'), null);
  assert.equal(await postNoticeToChat(fakeRun().run, 5, '   '), null);
  const { run, calls } = fakeRun({ duplicate: true });
  assert.equal(await postNoticeToChat(run, 5, 'same'), null);
  assert.ok(!calls.some(call => /INSERT INTO hr_chat_messages/.test(call.sql)));
});

test('面試通知：站內鈴鐺之外，也寫進工作者的系統通知聊天室（補寄 LINE 時不再重複寫）', async () => {
  const posted = [];
  const created = [];
  const run = async sql => (/FROM hr_members WHERE worker_id/.test(sql) ? [{ id: 31, line_user_id: 'Uline', role: 'worker', email: null }] : []);
  const pushed = [];
  const count = await notifyWorkerInterview({ workerId: 5, interviewAt: '2026-12-20T06:00:00.000Z', method: 'line', location: '台北辦公室' }, {
    run, inbox: { create: async (memberId, kind) => { created.push([memberId, kind]); } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    push: async (to, messages) => { pushed.push(to); }, mail: null,
    chat: async (memberId, text) => { posted.push([memberId, text]); },
  });
  assert.equal(count, 1);
  assert.deepEqual(created, [[31, 'interview']]);
  assert.equal(posted.length, 1, '聊天室只寫一次');
  assert.equal(posted[0][0], 31);
  assert.match(posted[0][1], /台北辦公室/);
  assert.deepEqual(pushed, ['Uline'], 'LINE 補寄照舊');
});

test('會員申請：寫進每位系統管理員的系統通知聊天室', async () => {
  const posted = [];
  const db = { async query(sql) {
    if (/FROM hr_members WHERE id=/.test(sql)) return { rows: [{ display_name: '安娜', requested_role: 'worker' }] };
    return { rows: [{ id: 1, email: 'a@example.test', line_user_id: null, active: true, admin_scope: 'system' }, { id: 2, email: 'b@example.test', line_user_id: null, active: true, admin_scope: 'system' }] };
  } };
  const authority = { adminEmails: [], rootLineIds: [], systemAdminScope: 'system' };
  const count = await notifyAdminsOfMemberRequestInChat(db, 9, authority, async (id, text) => { posted.push([id, text]); });
  assert.equal(count, posted.length);
  assert.ok(posted.length >= 1);
  assert.match(posted[0][1], /有新的會員申請：安娜（申請身分：工作者）/);
});

test('接線：管理員看不到別人的系統通知聊天室、系統通知聊天室不能發言、畫面唯讀', () => {
  const access = read('src/lib/hr-chat-room-access.js');
  assert.match(access, /\$2::text='admin' AND NOT \(r\.room_type='direct' AND r\.direct_key LIKE 'notice:%'\)/);
  const route = read('src/app/api/hr/chat/route.js');
  assert.match(route, /\$1::text='admin' AND NOT \(r\.room_type='direct' AND r\.direct_key LIKE 'notice:%'\)/);
  assert.match(route, /if\(isNoticeRoom\(room\)\)return NextResponse\.json\(\{error:'系統通知聊天室只能閱讀，不能發言。'\},\{status:403\}\)/);
  assert.match(route, /roomType:'notice',title:'系統通知'/);
  assert.match(read('src/app/api/hr/call/route.js'), /if\(isNoticeRoom\(room\)\)return NextResponse\.json\(\{error:'系統通知聊天室不能通話。'/);
  const ui = read('src/components/HrChat.jsx');
  assert.match(ui, /selectedRoom\?\.roomType==='notice'\?\{display:'none'\}/);
  assert.match(ui, /selectedRoom&&selectedRoom\.roomType!=='notice'&&<div className=\{`hr-call-actions/);
  assert.match(ui, /noticeEmpty:'目前沒有系統通知。'/);
  assert.match(ui, /noticeEmpty:'No system notices yet\.'/);
  assert.match(ui, /room\.roomType==='notice'\?text\.noticeTag/);
});

test('接線：LINE／Email 通知、證件到期、行程提醒、會員申請都會寫進聊天室', () => {
  assert.match(read('src/lib/hr-member-notices.js'), /chatChannel\(deps\)/);
  assert.match(read('src/lib/hr-expiry-reminders-store.js'), /hr-chat-notices-db'\)\)\.postNotice\(recipient\.memberId/);
  assert.match(read('src/lib/hr-schedule-reminders-store.js'), /hr-chat-notices-db'\)\)\.postNotice/);
  assert.match(read('src/app/api/hr/member-request/route.js'), /notifyAdminsOfMemberRequestInChat\(pool, member\.id/);
});

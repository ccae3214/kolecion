import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { escapeLike, findChattableMember, listFriends, MEMBER_SEARCH_LIMIT, memberChatKey, normalizeMemberSearchTerm, rememberAdminIdentity, rolesMatchingKeyword, searchMembers } from '../src/lib/hr-chat-friends.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('好友識別碼：環境變數管理員用 admin:<email>，其他人用 member:<編號>', () => {
  assert.equal(memberChatKey({ id: 7, email: 'Allen@Example.com' }, ['allen@example.com'], []), 'admin:allen@example.com');
  assert.equal(memberChatKey({ id: 7, email: null, line_user_id: 'U123' }, [], ['U123']), 'admin:U123');
  assert.equal(memberChatKey({ id: 8, email: 'ryan@example.com' }, ['allen@example.com'], []), 'member:8');
});

// 用假的資料庫依 SQL 內容回傳資料，驗證合併與過濾規則。
function fakeRun({ chatted = [], admins = [], directory = [] }) {
  return async sql => {
    if (sql.includes('FROM hr_chat_participants me')) return chatted;
    if (sql.includes("m.admin_scope='system'")) return admins;
    if (sql.includes('FROM hr_chat_directory')) return directory;
    throw new Error(`unexpected sql: ${sql}`);
  };
}

test('單獨聊天過的人自動成為好友（不含自己），一般會員看不到管理員名錄', async () => {
  const run = fakeRun({
    chatted: [{ key: 'member:5', name: 'Maria', member_id: 5, room_id: 11, role: 'worker', admin_scope: 'none', agency_name: null }],
    admins: [{ id: 1, email: 'ryan@example.com', line_user_id: null, display_name: 'RYAN' }],
    directory: [{ participant_key: 'admin:allen@example.com', display_name: 'ALLEN' }],
  });
  const friends = await listFriends(run, { principal: { role: 'worker' }, selfKey: 'member:9' });
  assert.deepEqual(friends.map(item => [item.key, item.chatted, item.roomId]), [['member:5', true, 11]]);
});

test('系統管理員彼此找得到：RYAN 看得到 ALLEN，ALLEN 看得到 RYAN，且不會列出自己', async () => {
  const data = {
    admins: [{ id: 1, email: 'ryan@example.com', line_user_id: null, display_name: 'RYAN' }],
    directory: [{ participant_key: 'admin:allen@example.com', display_name: 'ALLEN' }],
  };
  const ryan = await listFriends(fakeRun(data), { principal: { role: 'admin', id: 1 }, selfKey: 'member:1' });
  assert.deepEqual(ryan.map(item => [item.name, item.key, item.role, item.memberId]), [['ALLEN', 'admin:allen@example.com', 'admin', null]]);
  const allen = await listFriends(fakeRun(data), { principal: { role: 'admin' }, selfKey: 'admin:allen@example.com' });
  assert.deepEqual(allen.map(item => [item.name, item.key, item.role, item.memberId]), [['RYAN', 'member:1', 'admin', 1]]);
});

test('管理員同時是會員時只列一次，且用他實際登入的 admin: 識別碼', async () => {
  const friends = await listFriends(fakeRun({
    admins: [{ id: 2, email: 'allen@example.com', line_user_id: null, display_name: 'ALLEN' }],
    directory: [{ participant_key: 'admin:allen@example.com', display_name: 'ALLEN' }],
  }), { principal: { role: 'admin', id: 1 }, selfKey: 'member:1', adminEmails: ['allen@example.com'] });
  assert.deepEqual(friends.map(item => [item.key, item.memberId]), [['admin:allen@example.com', 2]]);
});

test('已經聊過的管理員保留聊天室編號並標成管理員', async () => {
  const friends = await listFriends(fakeRun({
    chatted: [{ key: 'admin:allen@example.com', name: 'ALLEN', member_id: null, room_id: 3, role: null, admin_scope: null, agency_name: null }],
    directory: [{ participant_key: 'admin:allen@example.com', display_name: 'ALLEN' }],
  }), { principal: { role: 'admin', id: 1 }, selfKey: 'member:1' });
  assert.deepEqual(friends.map(item => [item.roomId, item.role, item.chatted]), [[3, 'admin', true]]);
});

test('記錄管理員名字：空白名字改用「管理者」，只在名字變動時才更新', async () => {
  const calls = [];
  await rememberAdminIdentity(async (sql, params) => calls.push({ sql, params }), 'admin:a@b.c', '  ');
  assert.deepEqual(calls[0].params, ['admin:a@b.c', '管理者']);
  assert.ok(calls[0].sql.includes('IS DISTINCT FROM EXCLUDED.display_name'));
});

test('聊天室 API 與畫面接上好友列表，英文與中文文字都有', async () => {
  const route = await read('../src/app/api/hr/chat/route.js');
  assert.ok(route.includes("searchParams.get('friends')==='1'"));
  assert.ok(route.includes("body.type==='friend'"));
  assert.ok(route.includes('只能私訊好友或其他系統管理員。'));
  assert.ok(route.includes('memberChatKey(targetRow,getAdminEmails(),getAdminLineUserIds())'));
  const schema = await read('../src/lib/hr-schema.js');
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS hr_chat_directory'));
  const chat = await read('../src/components/HrChat.jsx');
  assert.ok(chat.includes("friends:'Friends'") && chat.includes("friends:'好友列表'"));
  assert.ok(chat.includes("roleAdmin:'System administrator'") && chat.includes("roleAdmin:'系統管理員'"));
  assert.ok(chat.includes("noFriends:'No friends yet.") && chat.includes("noFriends:'還沒有好友。"));
});

test('搜尋關鍵字：萬用字元當一般文字、去掉多餘空白、最長 100 字、身分關鍵字對應身分', () => {
  assert.equal(escapeLike('100%_a\\b'), '100\\%\\_a\\\\b');
  assert.equal(normalizeMemberSearchTerm('  Maria   Cruz  '), 'Maria Cruz');
  assert.equal(normalizeMemberSearchTerm('a'.repeat(500)).length, 100);
  assert.equal(normalizeMemberSearchTerm(null), '');
  assert.deepEqual(rolesMatchingKeyword('工作者'), ['worker']);
  assert.deepEqual(rolesMatchingKeyword('WORKER'), ['worker']);
  assert.deepEqual(rolesMatchingKeyword('雇主'), ['employer']);
  assert.deepEqual(rolesMatchingKeyword('maria'), []);
  assert.deepEqual(rolesMatchingKeyword(''), []);
});

test('searchMembers：空白不查資料庫；結果排除自己、最多 30 筆、管理員身分標成 admin', async () => {
  let calls = 0;
  const empty = await searchMembers(async () => { calls += 1; return []; }, { term: '   ', selfKey: 'member:1' });
  assert.deepEqual(empty, []);
  assert.equal(calls, 0);

  const rows = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, email: `m${index + 1}@t.test`, line_user_id: null, display_name: `M${index + 1}`, role: 'worker', admin_scope: 'none', agency_name: null }));
  rows[1] = { ...rows[1], role: 'system_admin', admin_scope: 'system' };
  let captured;
  const result = await searchMembers(async (sql, params) => { captured = { sql, params }; return rows; }, { term: ' 100% ', selfKey: 'member:1' });
  assert.equal(result.length, MEMBER_SEARCH_LIMIT);
  assert.ok(!result.some(item => item.key === 'member:1'), '不含自己');
  assert.equal(result.find(item => item.memberId === 2).role, 'admin');
  assert.deepEqual(captured.params[0], '%100\\%%');
  assert.match(captured.sql, /m\.active=TRUE AND m\.role IS NOT NULL AND m\.deleted_at IS NULL/, '只列啟用中、已有身分、未刪除的會員');
  assert.match(captured.sql, /LIMIT 31/);
  assert.deepEqual(result[0], { key: 'member:2', name: 'M2', role: 'admin', agencyName: '', memberId: 2, roomId: null, chatted: false, detail: 'm2@t.test' });
});

test('findChattableMember：壞編號不查資料庫；找不到或是自己回 null', async () => {
  let calls = 0;
  const run = rows => async () => { calls += 1; return rows; };
  for (const bad of [null, undefined, '', 0, -1, 1.5, 'abc', '1;DROP', NaN, {}]) assert.equal(await findChattableMember(run([]), { memberId: bad, selfKey: 'x' }), null, String(bad));
  assert.equal(calls, 0);
  assert.equal(await findChattableMember(run([]), { memberId: 5, selfKey: 'x' }), null);
  const row = { id: 5, email: 'a@t.test', line_user_id: null, display_name: 'A', role: 'employer', admin_scope: 'none', agency_name: 'TW' };
  assert.equal(await findChattableMember(run([row]), { memberId: '5', selfKey: 'member:5' }), null, '不能對自己');
  assert.deepEqual(await findChattableMember(run([row]), { memberId: '5', selfKey: 'member:9' }), { key: 'member:5', name: 'A', role: 'employer', agencyName: 'TW', memberId: 5, roomId: null, chatted: false, detail: 'a@t.test' });
});

test('聊天室 API 與畫面：只有系統管理員能搜尋全部會員，畫面有中英文「找不到會員」文字', async () => {
  const route = await read('../src/app/api/hr/chat/route.js');
  assert.match(route, /searchParams\.has\('memberSearch'\)/);
  assert.match(route, /if\(principal\.role!=='admin'\)return NextResponse\.json\(\{error:'只有系統管理員可以搜尋所有會員。',en:/);
  assert.match(route, /principal\.role==='admin'&&!friend/, '只有管理員能用會員編號開私訊');
  assert.match(route, /canSearchMembers:principal\.role==='admin'/);
  const ui = await read('../src/components/HrChat.jsx');
  assert.match(ui, /noMembers:'No matching members\.'/);
  assert.match(ui, /noMembers:'找不到符合的會員。'/);
  assert.match(ui, /canSearchMembers/);
});

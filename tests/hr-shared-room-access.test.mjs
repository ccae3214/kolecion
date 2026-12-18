import assert from 'node:assert/strict';
import test from 'node:test';
import { getReaderKey, isOwnChatMessage, accessibleRoom } from '../src/lib/hr-chat-room-access.js';

test('shared chat identity keeps existing member, admin email and LINE identifiers', () => {
  const session = { user: { email: ' Owner@Example.test ', lineUserId: 'Ufixture' } };
  assert.equal(getReaderKey({ id: 33 }, session), 'member:33');
  assert.equal(getReaderKey({}, session), 'admin:owner@example.test');
  assert.equal(getReaderKey({}, { user: { lineUserId: 'Ufixture' } }), 'admin:Ufixture');
});

test('自己的訊息判斷：環境變數管理員沒有會員編號，也要認得出自己發的（氣泡靠右）', () => {
  const adminSession = { user: { email: 'Boss@Example.test', name: 'Boss' } };
  const envAdmin = { role: 'admin', name: 'Boss' };
  // 新訊息有 sender_key：同一個管理員是自己的，別的管理員不是
  assert.equal(isOwnChatMessage({ member_id: null, sender_key: 'admin:boss@example.test', sender_name: 'Boss', sender_role: 'admin' }, envAdmin, adminSession), true);
  assert.equal(isOwnChatMessage({ member_id: null, sender_key: 'admin:other@example.test', sender_name: 'Boss', sender_role: 'admin' }, envAdmin, adminSession), false);
  // 舊訊息沒有 sender_key：管理員同名推定為本人，異名不是
  assert.equal(isOwnChatMessage({ member_id: null, sender_key: null, sender_name: 'Boss', sender_role: 'admin' }, envAdmin, adminSession), true);
  assert.equal(isOwnChatMessage({ member_id: null, sender_key: null, sender_name: 'Other', sender_role: 'admin' }, envAdmin, adminSession), false);
  // 會員訊息維持用編號判斷（字串／數字都要比得到）
  const member = { role: 'worker', id: 7, name: 'Worker' };
  assert.equal(isOwnChatMessage({ member_id: '7', sender_key: null, sender_name: 'Worker', sender_role: 'worker' }, member, { user: {} }), true);
  assert.equal(isOwnChatMessage({ member_id: 8, sender_key: 'member:8', sender_name: 'Other', sender_role: 'worker' }, member, { user: {} }), false);
  // 管理員看會員的訊息不是自己的
  assert.equal(isOwnChatMessage({ member_id: 7, sender_key: 'member:7', sender_name: 'Worker', sender_role: 'worker' }, envAdmin, adminSession), false);
});

test('room query supplies the worker, employer, agency, delegated broker and center scopes', async () => {
  const session = { user: {} };
  for (const [principal, args] of [
    [{role:'worker', id:7, worker_id:12}, [42,'worker',null,12,null,null,7,'member:7']],
    [{role:'employer', id:8, employer_id:13}, [42,'employer',null,null,13,null,8,'member:8']],
    [{role:'agency', id:9, agency_id:14, agency_type:'taiwan'}, [42,'agency',14,null,null,'taiwan',9,'member:9']],
    [{role:'training_center', id:10, training_center_id:99}, [42,'training_center',null,null,null,null,99,'member:10']],
  ]) {
    const load = async (sql, actual) => {
      assert.deepEqual(actual,args);
      assert.match(sql,/r\.id=\$1 AND/);
      assert.match(sql,/ja\.taiwan_agency_id=\$3 AND \(ja\.broker_member_id IS NULL OR ja\.broker_member_id=\$7\)/);
      assert.match(sql,/p\.participant_key=\$8/);
      return [];
    };
    assert.equal(await accessibleRoom(load,42,principal,session),null);
    assert.deepEqual(await accessibleRoom(async () => [{id:42}],42,principal,session),{id:42});
  }
});

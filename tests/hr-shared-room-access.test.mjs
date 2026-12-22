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

test('案件房：菲律賓仲介與台灣仲介同事都進得了，無關者進不了（第四輪第 1 項）', async () => {
  const session = { user: {} };
  // 案件：工人 12（菲律賓仲介 20）、雇主 13、案件負責台灣仲介 14。
  const roomRow = { id: 42, room_type: 'case', case_id: 5, worker_id: 12, employer_id: 13, worker_agency_id: 20, case_taiwan_agency_id: 14 };
  const load = async () => [roomRow];
  const phAgency = { role: 'agency', id: 21, agency_id: 20, agency_type: 'philippines' };
  const twColleague = { role: 'agency', id: 22, agency_id: 14, agency_type: 'taiwan' }; // 不是負責業務的同事
  assert.equal((await accessibleRoom(load, 42, phAgency, session))?.id, 42, '菲律賓仲介可進案件房');
  assert.equal((await accessibleRoom(load, 42, twColleague, session))?.id, 42, '台灣仲介同事可進案件房');
  assert.equal((await accessibleRoom(load, 42, { role: 'worker', id: 7, worker_id: 12 }, session))?.id, 42);
  assert.equal((await accessibleRoom(load, 42, { role: 'employer', id: 8, employer_id: 13 }, session))?.id, 42);
  assert.equal((await accessibleRoom(load, 42, { role: 'admin', id: 1 }, session))?.id, 42);
  // 無關者：別間菲律賓／台灣仲介、別的工人／雇主、訓練中心都進不了。
  for (const principal of [
    { role: 'agency', id: 23, agency_id: 99, agency_type: 'philippines' },
    { role: 'agency', id: 24, agency_id: 98, agency_type: 'taiwan' },
    { role: 'worker', id: 9, worker_id: 77 },
    { role: 'employer', id: 10, employer_id: 78 },
    { role: 'training_center', id: 11, training_center_id: 5 },
  ]) assert.equal(await accessibleRoom(load, 42, principal, session), null, JSON.stringify(principal));
});

test('其他房型口徑不變：機構房、訓練中心房、私訊', async () => {
  const session = { user: {} };
  const agencyRoom = { id: 1, room_type: 'agency', agency_id: 20 };
  assert.equal((await accessibleRoom(async () => [agencyRoom], 1, { role: 'agency', id: 21, agency_id: 20 }, session))?.id, 1);
  assert.equal(await accessibleRoom(async () => [agencyRoom], 1, { role: 'agency', id: 22, agency_id: 14 }, session), null);
  const centerRoom = { id: 2, room_type: 'training_center', center_id: 5, worker_enrolled: true, agency_enrolled: false };
  assert.equal((await accessibleRoom(async () => [centerRoom], 2, { role: 'training_center', id: 9, training_center_id: 5 }, session))?.id, 2);
  assert.equal((await accessibleRoom(async () => [centerRoom], 2, { role: 'worker', id: 7, worker_id: 12 }, session))?.id, 2);
  assert.equal(await accessibleRoom(async () => [{ ...centerRoom, worker_enrolled: false }], 2, { role: 'worker', id: 7, worker_id: 12 }, session), null);
  const directRoom = { id: 3, room_type: 'direct', is_participant: true };
  assert.equal((await accessibleRoom(async () => [directRoom], 3, { role: 'worker', id: 7, worker_id: 12 }, session))?.id, 3);
  assert.equal(await accessibleRoom(async () => [{ ...directRoom, is_participant: false }], 3, { role: 'worker', id: 7, worker_id: 12 }, session), null);
  assert.equal(await accessibleRoom(async () => [], 999, { role: 'admin', id: 1 }, session), null, '房間不存在回 null');
});

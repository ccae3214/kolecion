import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withIdempotency, requestHash, validIdempotencyKey } from '../src/lib/hr-idempotency.js';
import { insertChatMessage, validClientMsgId } from '../src/lib/hr-chat-send.js';
import { ensureDefaultCaseFeesForCase } from '../src/lib/hr-case-fees-store.js';

// 記憶體版 hr_idempotency_keys：照 SQL 語意模擬 claim/complete/release。
function fakeIdempotencyDb() {
  const table = new Map();
  const id = (a, r, k) => `${a}|${r}|${k}`;
  return {
    table,
    async query(sql, params = []) {
      if (/DELETE FROM hr_idempotency_keys WHERE created_at/.test(sql)) return { rows: [] };
      if (/INSERT INTO hr_idempotency_keys/.test(sql)) {
        const [actor, route, key, hash] = params;
        if (table.has(id(actor, route, key))) return { rows: [] };
        table.set(id(actor, route, key), { request_hash: hash, response_status: null, response_body: null });
        return { rows: [{ idem_key: key }] };
      }
      if (/SELECT request_hash/.test(sql)) {
        const row = table.get(id(params[0], params[1], params[2]));
        return { rows: row ? [{ ...row, stale: false }] : [] };
      }
      if (/UPDATE hr_idempotency_keys SET response_status/.test(sql)) {
        const row = table.get(id(params[0], params[1], params[2]));
        if (row) { row.response_status = params[3]; row.response_body = JSON.parse(params[4]); }
        return { rows: [] };
      }
      if (/DELETE FROM hr_idempotency_keys/.test(sql)) {
        const row = table.get(id(params[0], params[1], params[2]));
        if (row && row.response_status == null) table.delete(id(params[0], params[1], params[2]));
        return { rows: [] };
      }
      throw new Error(sql);
    },
  };
}

const KEY = '123e4567-e89b-12d3-a456-426614174000';

test('同 key 同內容送兩次：handler 只跑一次，第二次回第一次回應', async () => {
  const db = fakeIdempotencyDb();
  let runs = 0;
  const handler = async () => { runs += 1; return { status: 201, body: { id: 42 } }; };
  const args = { key: KEY, actor: 'member:1', route: 'POST /api/hr:worker', body: { type: 'worker', name: 'Maria' } };
  const first = await withIdempotency(db, args, handler);
  const second = await withIdempotency(db, args, handler);
  assert.equal(runs, 1);
  assert.equal(first.replayed, false);
  assert.deepEqual(second, { status: 201, body: { id: 42 }, replayed: true });
});

test('同 key 不同內容回 409，不執行 handler', async () => {
  const db = fakeIdempotencyDb();
  let runs = 0;
  const handler = async () => { runs += 1; return { status: 201, body: { id: 1 } }; };
  await withIdempotency(db, { key: KEY, actor: 'member:1', route: 'r', body: { name: 'A' } }, handler);
  const conflict = await withIdempotency(db, { key: KEY, actor: 'member:1', route: 'r', body: { name: 'B' } }, handler);
  assert.equal(runs, 1);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'idempotency_conflict');
});

test('沒帶 key / key 格式不對：照常執行（向後相容）', async () => {
  const db = fakeIdempotencyDb();
  let runs = 0;
  const handler = async () => { runs += 1; return { status: 200, body: { runs } }; };
  await withIdempotency(db, { key: null, actor: 'a', route: 'r', body: {} }, handler);
  await withIdempotency(db, { key: 'bad key!', actor: 'a', route: 'r', body: {} }, handler);
  assert.equal(runs, 2);
  assert.equal(validIdempotencyKey(KEY), true);
  assert.equal(validIdempotencyKey('short'), false);
});

test('handler 丟錯或回 5xx 不快取：同 key 重送可真的重跑', async () => {
  const db = fakeIdempotencyDb();
  let runs = 0;
  const args = { key: KEY, actor: 'a', route: 'r', body: { x: 1 } };
  await assert.rejects(withIdempotency(db, args, async () => { runs += 1; throw new Error('db down'); }));
  const retry = await withIdempotency(db, args, async () => { runs += 1; return { status: 500, body: { error: 'x' } }; });
  assert.equal(retry.status, 500);
  const ok = await withIdempotency(db, args, async () => { runs += 1; return { status: 201, body: { id: 7 } }; });
  assert.equal(ok.status, 201);
  assert.equal(runs, 3);
});

test('requestHash 對欄位順序不敏感、對內容敏感', () => {
  assert.equal(requestHash({ a: 1, b: { c: 2, d: 3 } }), requestHash({ b: { d: 3, c: 2 }, a: 1 }));
  assert.notEqual(requestHash({ a: 1 }), requestHash({ a: 2 }));
});

test('聊天同 clientMsgId 只建一則，第二次回既有訊息', async () => {
  const messages = [];
  const run = async (sql, params) => {
    if (/INSERT INTO hr_chat_messages/.test(sql)) {
      const [roomId, memberId, senderKey, senderName, senderRole, body, clientMsgId] = params;
      const dup = clientMsgId && messages.find(m => m.room_id === roomId && m.sender_key === senderKey && m.client_msg_id === clientMsgId);
      if (dup) return [];
      const row = { id: messages.length + 1, room_id: roomId, member_id: memberId, sender_key: senderKey, sender_name: senderName, sender_role: senderRole, body, client_msg_id: clientMsgId, created_at: 'now' };
      messages.push(row);
      return [row];
    }
    if (/SELECT[\s\S]*FROM hr_chat_messages/.test(sql)) {
      return messages.filter(m => m.room_id === params[0] && m.sender_key === params[1] && m.client_msg_id === params[2]);
    }
    throw new Error(sql);
  };
  const args = { roomId: 5, memberId: 9, senderKey: 'member:9', senderName: 'A', senderRole: 'worker', body: 'hello', clientMsgId: KEY };
  const first = await insertChatMessage(run, args);
  const second = await insertChatMessage(run, args);
  assert.equal(messages.length, 1);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(second.message.id, first.message.id);
  assert.equal(validClientMsgId(KEY), KEY);
  assert.equal(validClientMsgId('nope!'), null);
});

test('預設費用 ensure 先取 advisory lock（同案件序列化），且不重複建既有費目', async () => {
  const fees = [{ fee_type: 'medical_first' }]; // 已有一筆（含 voided 情境同理）
  const lockCalls = [];
  const db = {
    totalCount: 1,
    async connect() { return { query: this.query.bind(this), release() {} }; },
    async query(sql, params = []) {
      if (/pg_advisory_xact_lock/.test(sql)) { lockCalls.push(params); return { rows: [] }; }
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql.trim())) return { rows: [] };
      if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 4, case_number: 'C-4', job_type: '工廠技術工' }] };
      if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: fees.map(f => ({ fee_type: f.fee_type })) };
      if (/INSERT INTO hr_case_fees/.test(sql)) {
        fees.push({ fee_type: params[2] });
        return { rows: [{ id: fees.length, fee_type: params[2] }] };
      }
      throw new Error(sql);
    },
  };
  const first = await ensureDefaultCaseFeesForCase(db, 4, 'admin');
  const second = await ensureDefaultCaseFeesForCase(db, 4, 'admin');
  assert.equal(lockCalls.length, 2, '每次 ensure 都先上鎖');
  assert.deepEqual(lockCalls[0], [727005, 4]);
  assert.equal(first.created, 2, '只補缺的 chinese_training_fee + placement_fee');
  assert.equal(second.created, 0, '第二次不重複建');
  assert.equal(fees.length, 3);
});

test('接線檢查：新增類路由帶 Idempotency-Key、文件同 sha 去重、聊天帶 clientMsgId', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/app/api/hr/_post/index.js'), /withIdempotency\(pool/);
  assert.match(read('src/app/api/hr/case-fees/route.js'), /withIdempotency\(pool/);
  assert.match(read('src/app/api/hr/learning/route.js'), /learning:quiz/);
  assert.match(read('src/app/api/hr/documents/route.js'), /duplicate: true/);
  assert.match(read('src/app/api/hr/chat/route.js'), /validClientMsgId\(body\.clientMsgId\)/);
  assert.match(read('src/components/HrChat.jsx'), /clientMsgId:pendingClientMsgId/);
  assert.match(read('src/components/HrManagement.jsx'), /postJsonIdempotent\('\/api\/hr', payload\)/);
  assert.match(read('src/components/HrCaseFees.jsx'), /postJsonIdempotent\(url, payload\)/);
});

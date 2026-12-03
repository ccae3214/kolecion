import assert from 'node:assert/strict';
import test from 'node:test';
import { getReaderKey, accessibleRoom } from '../src/lib/hr-chat-room-access.js';

test('shared chat identity keeps existing member, admin email and LINE identifiers', () => {
  const session = { user: { email: ' Owner@Example.test ', lineUserId: 'Ufixture' } };
  assert.equal(getReaderKey({ id: 33 }, session), 'member:33');
  assert.equal(getReaderKey({}, session), 'admin:owner@example.test');
  assert.equal(getReaderKey({}, { user: { lineUserId: 'Ufixture' } }), 'admin:Ufixture');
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

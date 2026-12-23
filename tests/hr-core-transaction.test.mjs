// core migration 交易化（盲點10）：失敗注入證明整段 rollback、成功才 commit，
// 且巢狀 identity/certification/文件搬移都走同一個 client。
import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureSchema } from '../src/lib/hr-schema.js';
import { resetMigrationJobs } from '../src/lib/migrate-once.js';

function fakeClient({ failOn = null } = {}) {
  const events = [];
  return {
    events,
    query: async sql => {
      const text = String(sql).trim();
      events.push(text.split(/\s+/).slice(0, 3).join(' '));
      if (failOn && text.includes(failOn)) throw Object.assign(new Error('injected failure'), { code: 'XX000' });
      if (text.includes('to_regclass')) return { rows: [{ name: null }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release: () => events.push('release'),
  };
}

test('core 中途失敗：BEGIN 後整段 ROLLBACK、不 COMMIT', async () => {
  resetMigrationJobs();
  const client = fakeClient({ failOn: 'CREATE TABLE IF NOT EXISTS hr_chat_rooms' });
  await assert.rejects(ensureSchema(client), /injected failure/);
  assert.equal(client.events[0], 'BEGIN');
  assert.equal(client.events.at(-1), 'ROLLBACK');
  assert.ok(!client.events.includes('COMMIT'));
  assert.ok(!client.events.includes('release'), 'runner 傳入的 client 不應被 ensureSchema 釋放');
});

test('core 成功：同一 client 跑完巢狀遷移後 COMMIT，文件搬移以 savepoint 隔離', async () => {
  resetMigrationJobs();
  const client = fakeClient();
  await ensureSchema(client);
  assert.equal(client.events[0], 'BEGIN');
  assert.equal(client.events.at(-1), 'COMMIT');
  assert.ok(client.events.some(event => event.startsWith('SAVEPOINT worker_documents')));
  assert.ok(client.events.some(event => event.startsWith('RELEASE SAVEPOINT')));
  // 巢狀 identity（hr_members）與 certification 表都在同一交易內建立。
  assert.ok(client.events.length > 60, `core 查詢數應 >60，實際 ${client.events.length}`);
});

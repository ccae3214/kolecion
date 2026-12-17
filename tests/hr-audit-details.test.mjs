import test from 'node:test';
import assert from 'node:assert/strict';

// 這支測試要攔截 pool.query，先給一個假連線字串（不會真的連資料庫）。
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:5432/test';
const { default: pool } = await import('../src/lib/db.js');
const { recordAdminAction } = await import('../src/lib/hr-audit.js');

test('管理員操作紀錄把「被改到的每一筆」寫進 details_data，不只是摘要筆數', async t => {
  const calls = [];
  t.mock.method(pool, 'query', async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; });
  const details = [
    { id: 11, label: 'C-4 · 體檢費（第一次）', before: { 收款狀態: '未收', 收款日: '—' }, after: { 收款狀態: '已收', 收款日: '2026-12-17' } },
    { id: 12, label: 'C-4 · Placement fee', before: { 收款狀態: '未收', 收款日: '—' }, after: { 收款狀態: '已收', 收款日: '2026-12-17' } },
  ];
  await recordAdminAction({
    principal: { id: 3, name: '王管理' }, session: { user: { email: 'a@example.invalid' } },
    action: '更新', type: 'billing', name: 'C-4', phrase: '批次更新 2 筆案件費用的收款狀態', details,
  });
  const insert = calls.find(call => /INSERT INTO hr_admin_audit_log/.test(call.sql));
  assert.ok(insert, '應該寫入操作紀錄');
  assert.match(insert.sql, /summary,details_data\)/);
  assert.deepEqual(JSON.parse(insert.params[8]), details);
  assert.equal(insert.params[7], '王管理系統管理員批次更新 2 筆案件費用的收款狀態');

  calls.length = 0;
  await recordAdminAction({ action: '新增', type: 'worker', phrase: '新增了Maria工作者' });
  const plain = calls.find(call => /INSERT INTO hr_admin_audit_log/.test(call.sql));
  assert.doesNotMatch(plain.sql, /details_data/, '沒有明細時維持原本寫法');
  assert.equal(plain.params.length, 8);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { HIRE_REVERT_ERRORS, autoMatchNote, revertHire } from '../src/lib/hr-hire-revert.js';
import { HIRE_REVERT_TEXT } from '../src/lib/hr-hire-revert-text.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// 假的連線池：記錄每一句 SQL，回傳指定的案件與錄用資料。
function fakePool({ caseRow = { id: 7, case_number: 'HR-2026-0007', worker_id: 31 }, hire = { id: 55, worker_id: 31, deposit_paid_at: null, job_order_id: 12, worker_name: 'Maria', employer_id: 8, employer_name: '雇主', taiwan_agency_id: 10, ph_agency_id: 20 } } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      const text = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: text, params });
      if (text.startsWith('SELECT id,case_number,worker_id FROM hr_cases')) return { rows: caseRow ? [caseRow] : [] };
      if (text.startsWith('SELECT cand.id,cand.worker_id')) return { rows: hire ? [hire] : [] };
      return { rows: [], rowCount: 1 };
    },
    release() { calls.push({ sql: 'release' }); },
  };
  return { calls, connect: async () => client };
}
const find = (pool, prefix) => pool.calls.find(call => call.sql.startsWith(prefix));
const order = pool => pool.calls.map(call => call.sql.split(' ').slice(0, 3).join(' '));

test('撤銷錄用：人選回到指定中、刪案件、清掉自動帶入的面試日期、需求單重新開放，同一個交易 COMMIT', async () => {
  const pool = fakePool();
  const result = await revertHire(pool, '7');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, caseId: 7, caseNumber: 'HR-2026-0007', workerId: 31, workerName: 'Maria', orderId: 12, candidateId: 55, employerId: 8, employerName: '雇主', twAgencyId: 10, phAgencyId: 20 });
  assert.deepEqual(find(pool, "UPDATE hr_job_order_candidates SET status='proposed'").params, [55]);
  assert.match(find(pool, "UPDATE hr_job_order_candidates SET status='proposed'").sql, /case_id=NULL,interview_at=NULL/);
  assert.deepEqual(find(pool, 'DELETE FROM hr_cases').params, [7]);
  const progress = find(pool, "DELETE FROM hr_worker_progress_steps");
  assert.deepEqual(progress.params, [31, '由需求單 #12 面試錄用自動帶入']);
  assert.match(progress.sql, /NOT EXISTS\(SELECT 1 FROM hr_cases c WHERE c\.worker_id=\$1 AND c\.status<>'closed'\)/);
  assert.deepEqual(find(pool, "UPDATE hr_job_orders SET status='open'").params, [12]);
  assert.match(find(pool, "UPDATE hr_job_orders SET status='open'").sql, /AND status='filled'/);
  // 順序：先解除連結再刪案件（candidates.case_id 有外鍵），最後 COMMIT 並釋放連線。
  const steps = order(pool);
  assert.ok(steps.indexOf('UPDATE hr_job_order_candidates SET') < steps.indexOf('DELETE FROM hr_cases'));
  assert.equal(steps.at(-2), 'COMMIT');
  assert.equal(steps.at(-1), 'release');
  assert.ok(!pool.calls.some(call => call.sql === 'ROLLBACK'));
});

test('撤銷錄用：人選不會被標成「錄用已取消」，仍能再被安排面試或錄用', async () => {
  const pool = fakePool();
  await revertHire(pool, 7);
  const update = find(pool, "UPDATE hr_job_order_candidates SET status='proposed'").sql;
  assert.ok(!/rejected|case-deleted/.test(update));
});

test('錄用時自動帶入的備註和撤銷時比對的是同一句（route.js 直接用 autoMatchNote）', async () => {
  assert.equal(autoMatchNote(12), '由需求單 #12 面試錄用自動帶入');
  const route = await read('../src/app/api/hr/route.js');
  assert.ok(route.includes('autoMatchNote(item.job_order_id)'));
  assert.ok(!route.includes('`由需求單 #${item.job_order_id} 面試錄用自動帶入`'));
});

test('不合法或不能撤銷的情況：不動任何資料並 ROLLBACK', async () => {
  for (const bad of [undefined, null, '', 'x', 0, -3, '1.5']) {
    const pool = fakePool();
    const result = await revertHire(pool, bad);
    assert.equal(result.status, 400, String(bad));
    assert.equal(pool.calls.length, 0, '編號不合法時不連資料庫');
  }
  const missing = fakePool({ caseRow: null });
  assert.equal((await revertHire(missing, 7)).body.code, 'case_not_found');
  const manual = fakePool({ hire: null });
  const notFromOrder = await revertHire(manual, 7);
  assert.equal(notFromOrder.status, 409);
  assert.equal(notFromOrder.body.code, 'not_from_order');
  const deposit = fakePool({ hire: { id: 55, worker_id: 31, deposit_paid_at: '2026-12-01T00:00:00Z', job_order_id: 12, worker_name: 'Maria' } });
  const paid = await revertHire(deposit, 7);
  assert.equal(paid.status, 409);
  assert.equal(paid.body.code, 'deposit_paid');
  for (const pool of [missing, manual, deposit]) {
    assert.ok(pool.calls.some(call => call.sql === 'ROLLBACK'));
    assert.ok(!pool.calls.some(call => call.sql.startsWith('DELETE') || call.sql.startsWith('UPDATE')), '被拒絕時不能有任何寫入');
    assert.equal(pool.calls.at(-1).sql, 'release');
  }
});

test('中途出錯：ROLLBACK、釋放連線並把錯誤丟出去', async () => {
  const pool = fakePool();
  const connect = pool.connect;
  pool.connect = async () => {
    const client = await connect();
    const original = client.query.bind(client);
    client.query = async (sql, params) => { if (/^DELETE FROM hr_cases/.test(sql.trim())) throw new Error('boom'); return original(sql, params); };
    return client;
  };
  await assert.rejects(() => revertHire(pool, 7), /boom/);
  assert.ok(pool.calls.some(call => call.sql === 'ROLLBACK'));
  assert.ok(!pool.calls.some(call => call.sql === 'COMMIT'));
  assert.equal(pool.calls.at(-1).sql, 'release');
});

test('路由只給系統管理者、檢查同源、寫入操作紀錄；管理者案件抽屜接上按鈕', async () => {
  const route = await read('../src/app/api/hr/hire-revert/route.js');
  assert.ok(route.includes("principal?.role !== 'admin'"));
  assert.ok(route.includes('requestIsSameOrigin(request)'));
  assert.ok(route.includes('recordAdminAction'));
  assert.ok(!/export async function (GET|DELETE|PATCH|PUT)/.test(route));
  const management = await read('../src/components/HrManagement.jsx');
  assert.ok(management.includes("revertHire={data.role==='admin'?"));
  assert.ok(management.includes("candidate.status==='passed'"), '只有由錄用建立的案件才顯示按鈕');
  assert.ok(management.includes("fetch('/api/hr/hire-revert'"));
  assert.ok(management.includes('copyFor(HIRE_REVERT_TEXT,lang).button'));
});

test('英文：按鈕、確認、成功、失敗與每個錯誤代碼都有中英文', () => {
  const { zh, en } = HIRE_REVERT_TEXT;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const code of [...Object.keys(HIRE_REVERT_ERRORS), 'origin']) {
    assert.ok(zh.errors[code], `zh 缺少 ${code}`);
    assert.ok(en.errors[code], `en 缺少 ${code}`);
  }
  assert.deepEqual(Object.keys(en.errors).sort(), Object.keys(zh.errors).sort());
  assert.ok(en.confirm('HR-1', 'Maria').includes('HR-1') && en.confirm('HR-1', 'Maria').includes('Maria'));
  assert.ok(zh.confirm('HR-1', 'Maria').includes('無法復原'));
  assert.ok(en.success('HR-1', 'Maria', 12).includes('#12'));
  assert.ok(!/[\u4e00-\u9fff]/.test(JSON.stringify({ ...en, confirm: en.confirm('A', 'B'), success: en.success('A', 'B', 1) })), '英文文案不能夾中文');
});

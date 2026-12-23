// 盲點 15：多寫入統一交易、文件類型 seed DO NOTHING、
// 投影漂移每日檢查＋狀態頁、audit 寫入失敗計數告警。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { withTransaction, asRun } from '../src/lib/hr-transaction.js';
import {
  AUDIT_FAILURE_KINDS, recordAuditFailure, auditFailureSummary, resetAuditFailureCounts,
} from '../src/lib/hr-audit-failures.js';
import { runDriftCheck, DRIFT_CHECK_JOB_NAME } from '../src/lib/hr-drift-check-store.js';
import { DRIFT_CHECKS, getSystemStatus } from '../src/lib/hr-system-status-store.js';
import { KNOWN_JOBS } from '../src/lib/hr-job-runs-store.js';
import { normalizeSchema } from '../src/lib/hr-schema-normalize.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakePool({ failOn = null, rollbackFails = false } = {}) {
  const calls = [];
  const client = {
    calls,
    released: false,
    query: async (sql, params) => {
      calls.push(sql);
      if (sql === 'ROLLBACK' && rollbackFails) throw new Error('connection lost');
      if (failOn && sql.includes(failOn)) throw Object.assign(new Error('boom'), { code: '23505' });
      return { rows: [{ id: 1 }], rowCount: 1 };
    },
    release() { this.released = true; },
  };
  return { client, connect: async () => client };
}

test('withTransaction：成功 BEGIN→work→COMMIT 並 release，run 回 rows', async () => {
  const pool = fakePool();
  const result = await withTransaction(pool, async (client, run) => {
    await client.query('UPDATE hr_cases SET status=$2 WHERE id=$1', [1, 'open']);
    const rows = await run('SELECT id FROM hr_cases WHERE id=$1', [1]);
    assert.deepEqual(rows, [{ id: 1 }]);
    return 'done';
  });
  assert.equal(result, 'done');
  assert.deepEqual(pool.client.calls, [
    'BEGIN',
    'UPDATE hr_cases SET status=$2 WHERE id=$1',
    'SELECT id FROM hr_cases WHERE id=$1',
    'COMMIT',
  ]);
  assert.equal(pool.client.released, true);
});

test('withTransaction：work 中途失敗整批 ROLLBACK、原錯誤照丟、仍 release', async () => {
  const pool = fakePool({ failOn: 'INSERT INTO hr_case_activity' });
  await assert.rejects(
    withTransaction(pool, async client => {
      await client.query('UPDATE hr_cases SET status=$2 WHERE id=$1', [1, 'closed']);
      await client.query('INSERT INTO hr_case_activity(case_id) VALUES($1)', [1]);
    }),
    error => error.code === '23505',
  );
  assert.equal(pool.client.calls.at(-1), 'ROLLBACK');
  assert.ok(!pool.client.calls.includes('COMMIT'));
  assert.equal(pool.client.released, true);
});

test('withTransaction：ROLLBACK 本身失敗不蓋掉原始錯誤', async () => {
  const pool = fakePool({ failOn: 'UPDATE hr_cases', rollbackFails: true });
  await assert.rejects(
    withTransaction(pool, async client => { await client.query('UPDATE hr_cases SET status=$2', ['x']); }),
    error => error.code === '23505',
  );
  assert.equal(pool.client.released, true);
});

test('asRun：pool／client 與 run 函式統一成回 rows 的函式', async () => {
  const runner = { query: async () => ({ rows: [{ n: 2 }] }) };
  assert.deepEqual(await asRun(runner)('SELECT 1'), [{ n: 2 }]);
  const fn = async () => [{ n: 3 }];
  assert.equal(asRun(fn), fn);
});

test('多寫入入口統一交易：route 與 _post 不再主寫入後裸寫 activity', () => {
  const route = read('src/app/api/hr/route.js');
  const cases = read('src/app/api/hr/_post/cases.js');
  assert.match(route, /import \{ withTransaction \} from '@\/lib\/hr-transaction';/);
  // case-status 與 case 兩個入口都包交易（同一功能兩入口一致）。
  assert.match(route, /body\.type === 'case-status'[\s\S]{0,400}withTransaction\(pool/);
  assert.match(route, /body\.type === 'application-step'[\s\S]{0,8000}withTransaction\(pool/);
  assert.match(cases, /withTransaction\(pool/);
  // activity 寫入帶 client（同交易），不是裸 pool。
  assert.ok(!route.includes("await recordActivity(result.body.id, actor, '更新案件'"));
  assert.ok(!cases.includes('await recordWorkerActivity(pool, workerId'));
});

test('案件層唯讀投影：體檢／訓練不再手寫雙寫案件層（已結案歷史更正除外）', () => {
  const agencyWorkers = read('src/app/api/hr/agency-workers/[id]/route.js');
  assert.ok(!agencyWorkers.includes('UPDATE hr_cases SET ${column}=$2,updated_at=NOW() WHERE worker_id=$1'),
    '工作者入口不應再手寫投影到案件層，靠 trigger');
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /case_status === 'closed'[\s\S]{0,200}UPDATE hr_cases SET \$\{column\}/,
    '案件入口只在已結案歷史更正時直寫案件列');
});

test('文件類型 seed 只補缺不覆寫：DO NOTHING、無 DO UPDATE', async () => {
  const inserts = [];
  const client = {
    query: async (sql, params) => {
      if (sql.includes('pg_tables')) {
        return { rows: params?.[1] === 'hr_worker_documents' ? [{ '?column?': 1 }] : [], rowCount: 0 };
      }
      if (sql.includes('pg_get_serial_sequence')) return { rows: [{ name: 'public.hr_worker_documents_id_seq' }] };
      if (sql.includes('INSERT INTO hr_document_types')) inserts.push(sql);
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  await normalizeSchema({ connect: async () => client });
  assert.ok(inserts.length > 0, 'seed 有跑');
  for (const sql of inserts) {
    assert.match(sql, /ON CONFLICT \(key\) DO NOTHING/);
    assert.ok(!sql.includes('DO UPDATE'), 'seed 不得覆寫管理員修改');
  }
});

function fakeMetaDb() {
  const meta = new Map();
  return {
    meta,
    query: async (sql, params) => {
      if (sql.includes('INSERT INTO hr_system_meta')) {
        const [key, detail] = params;
        const prev = meta.get(key);
        meta.set(key, {
          key,
          value: String((Number(prev?.value || 0) || 0) + 1),
          detail,
          updated_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("key LIKE 'audit_write_failures:%'")) {
        return { rows: [...meta.values()], rowCount: meta.size };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('audit 失敗計數：五套都計、持久化累計、狀態彙總取持久與程序內大者', async () => {
  resetAuditFailureCounts();
  const db = fakeMetaDb();
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args);
  try {
    await recordAuditFailure('admin', Object.assign(new Error('x'), { code: '42P01' }), { db });
    await recordAuditFailure('admin', new Error('y'), { db });
    await recordAuditFailure('agency', new Error('z'), { db });
    await recordAuditFailure('training_center', new Error('z'), { db });
    await recordAuditFailure('worker', new Error('z'), { db });
    await recordAuditFailure('employer', new Error('z'), { db });
  } finally { console.error = originalError; }
  assert.ok(errors.some(args => args[0] === 'hr_audit_write_failed' && args[1] === 'admin'));
  const summary = await auditFailureSummary(db);
  assert.deepEqual(summary.map(row => row.kind), AUDIT_FAILURE_KINDS);
  const byKind = Object.fromEntries(summary.map(row => [row.kind, row]));
  assert.equal(byKind.admin.count, 2);
  assert.equal(byKind.admin.persistedCount, 2);
  assert.equal(byKind.admin.processCount, 2);
  assert.equal(byKind.agency.count, 1);
  assert.equal(byKind.training_center.count, 1);
  assert.equal(byKind.worker.count, 1);
  assert.equal(byKind.employer.count, 1);
  assert.ok(byKind.admin.lastAt);
  resetAuditFailureCounts();
});

test('audit 失敗計數：DB 寫不進去時程序內計數仍在、不丟錯', async () => {
  resetAuditFailureCounts();
  const db = { query: async () => { throw new Error('db down'); } };
  const originalError = console.error;
  console.error = () => {};
  try {
    await recordAuditFailure('worker', new Error('x'), { db });
  } finally { console.error = originalError; }
  const summary = await auditFailureSummary(db);
  assert.equal(summary.find(row => row.kind === 'worker').count, 1);
  assert.equal(summary.find(row => row.kind === 'worker').persistedCount, 0);
  resetAuditFailureCounts();
});

test('五套 audit 寫入失敗都接上計數（不只 console.error 吞掉）', () => {
  const expectations = [
    ['src/lib/hr-audit.js', "recordAuditFailure('admin'"],
    ['src/lib/hr-agency-audit.js', "recordAuditFailure('agency'"],
    ['src/lib/hr-tc-audit.js', "recordAuditFailure('training_center'"],
    ['src/lib/hr-worker-log.js', "recordAuditFailure('worker'"],
    ['src/lib/hr-employer-log.js', "recordAuditFailure('employer'"],
  ];
  for (const [path, needle] of expectations) {
    assert.ok(read(path).includes(needle), `${path} 應計數 audit 失敗`);
  }
});

test('漂移檢查含體檢／訓練投影漂移，且全部只計數不改資料', () => {
  const keys = DRIFT_CHECKS.map(([key]) => key);
  assert.ok(keys.includes('health_projection_drift'));
  assert.ok(keys.includes('step_projection_drift'));
  for (const [, sql] of DRIFT_CHECKS) {
    assert.match(sql, /count\(\*\)/);
    assert.ok(!/UPDATE|DELETE|INSERT/.test(sql));
  }
});

test('每日漂移檢查：彙總總數、單項失敗不擋、>0 告警 log', async () => {
  const counts = { step_projection_drift: 2, health_projection_drift: 1 };
  const db = {
    query: async sql => {
      for (const [key, checkSql] of DRIFT_CHECKS) {
        if (sql === checkSql) {
          if (key === 'passed_without_case') throw Object.assign(new Error('no table'), { code: '42P01' });
          return { rows: [{ n: counts[key] || 0 }] };
        }
      }
      return { rows: [{ n: 0 }] };
    },
  };
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args);
  let result;
  try { result = await runDriftCheck({ db }); } finally { console.error = originalError; }
  assert.equal(result.totalDrift, 3);
  assert.equal(result.processed, 3);
  assert.equal(result.step_projection_drift, 2);
  assert.equal(result.checksFailed, 1);
  assert.ok(errors.some(args => args[0] === 'hr_drift_check_alert'));
});

test('每日漂移檢查：全部檢查跑不起來才 throw（job 記 failed）', async () => {
  const db = { query: async () => { throw new Error('db down'); } };
  const originalError = console.error;
  console.error = () => {};
  try {
    await assert.rejects(runDriftCheck({ db }), /drift_check_all_failed/);
  } finally { console.error = originalError; }
});

test('drift-check 是已知 job、啟動時有排程（HR_DRIFT_CHECK=off 可停）', () => {
  assert.ok(KNOWN_JOBS.includes(DRIFT_CHECK_JOB_NAME));
  const instrumentation = read('src/instrumentation-node.js');
  assert.match(instrumentation, /HR_DRIFT_CHECK !== 'off'\) startDriftCheckJob\(\)/);
});

test('系統狀態彙總含 audit 失敗與最近每日漂移檢查', async () => {
  resetAuditFailureCounts();
  const db = {
    query: async (sql, params) => {
      if (sql.includes("key LIKE 'audit_write_failures:%'")) {
        return { rows: [{ key: 'audit_write_failures:admin', value: '4', detail: '42P01', updated_at: new Date() }] };
      }
      if (sql.includes("job_name='drift-check'")) {
        return { rows: [{ status: 'success', started_at: new Date(), finished_at: new Date(), detail: '{"totalDrift":3}', error_code: '' }] };
      }
      if (/count\(\*\)::int AS n/.test(sql)) return { rows: [{ n: 0 }] };
      return { rows: [], rowCount: 0 };
    },
  };
  const status = await getSystemStatus({ db, env: {} });
  assert.equal(status.auditFailures.find(row => row.kind === 'admin').count, 4);
  assert.equal(status.driftLastCheck.totalDrift, 3);
  assert.equal(status.driftLastCheck.status, 'success');
  assert.ok(status.drift.some(row => row.key === 'health_projection_drift'));
  resetAuditFailureCounts();
});

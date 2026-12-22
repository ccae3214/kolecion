import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  deriveCaseStep, isStepRevocation, autoFillAllowed,
  caseStepsProjectionSql, effectiveStepsCteSql, caseArrivedSql, workerArrivedSql,
} from '../src/lib/hr-step-source.js';
import { writeWorkerStep, writeCaseStep, projectWorkerStepsToCase } from '../src/lib/hr-step-source-store.js';
import {
  RETENTION_POLICY, RETENTION_EXCLUDED, retentionDue, retentionMode,
  retentionCountSql, retentionDeleteSql,
} from '../src/lib/hr-retention.js';
import { runDataRetention } from '../src/lib/hr-retention-store.js';
import {
  VERSIONED_MIGRATIONS, migrationRegistryStatus, runVersionedMigration,
} from '../src/lib/hr-migration-watermark.js';
import {
  STEPS_TRIGGER_SQL, RECONCILE_PROJECTION_SQL, STEPS_SINGLE_SOURCE_WATERMARK,
  syncWorkerStatusSchema, BACKFILL_STEPS_SQL,
} from '../src/lib/hr-worker-status-sync.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('投影顯示：進行中以工人層為準、已結案看歷史、工人層沒列才 fallback 舊值', () => {
  const worker = { completed_on: '2026-01-02', note: 'w', source: 'manual' };
  const caseRow = { completed_on: '2026-01-01', note: 'c' };
  assert.equal(deriveCaseStep({ workerStep: worker, caseStep: caseRow, caseStatus: 'open' }).completed_on, '2026-01-02');
  assert.equal(deriveCaseStep({ workerStep: worker, caseStep: caseRow, caseStatus: 'open' }).step_source, 'worker');
  assert.equal(deriveCaseStep({ workerStep: worker, caseStep: caseRow, caseStatus: 'closed' }).completed_on, '2026-01-01');
  assert.equal(deriveCaseStep({ workerStep: worker, caseStep: caseRow, caseStatus: 'closed' }).step_source, 'case_history');
  assert.equal(deriveCaseStep({ workerStep: null, caseStep: caseRow, caseStatus: 'open' }).step_source, 'case_legacy');
  // 更正撤銷墓碑：工人層已清空，不 fallback 舊投影
  const revoked = { completed_on: null, corrected_at: '2026-01-03T00:00:00Z' };
  const derived = deriveCaseStep({ workerStep: revoked, caseStep: caseRow, caseStatus: 'open' });
  assert.equal(derived.completed_on, null);
  assert.equal(derived.step_source, 'worker');
});

test('更正墓碑：清空已填日期才算撤銷；自動帶入不覆寫、不復活', () => {
  assert.equal(isStepRevocation({ completed_on: '2026-01-01' }, { startedOn: null, completedOn: null }), true);
  assert.equal(isStepRevocation({ completed_on: null }, { startedOn: null, completedOn: null }), false);
  assert.equal(isStepRevocation({ completed_on: '2026-01-01' }, { completedOn: '2026-01-02' }), false);
  assert.equal(autoFillAllowed(null), true);
  assert.equal(autoFillAllowed({ completed_on: null, corrected_at: null }), true);
  assert.equal(autoFillAllowed({ completed_on: '2026-01-01' }), false);
  assert.equal(autoFillAllowed({ completed_on: null, corrected_at: '2026-01-03' }), false);
});

test('讀取口徑 SQL：工人層優先、案件層只補沒列的舊資料', () => {
  const cte = effectiveStepsCteSql(1);
  assert.match(cte, /NOT EXISTS \(SELECT 1 FROM hr_worker_progress_steps w2/);
  assert.match(cte, /\(step_source='worker'\) DESC/);
  const projection = caseStepsProjectionSql(' WHERE case_id IN (1)');
  assert.match(projection, /'case_history'/);
  assert.match(projection, /'case_legacy'/);
  assert.match(projection, /WHERE case_id IN \(1\) ORDER BY case_id,id/);
  // 入境判斷：工人層有列（即使已清空）就不再認案件舊值
  assert.match(caseArrivedSql('c'), /NOT EXISTS\(SELECT 1 FROM hr_worker_progress_steps/);
  assert.match(workerArrivedSql(1), /NOT EXISTS/);
});

test('寫入層：工人層寫入帶來源與墓碑邏輯；auto 不覆寫已填／已撤銷', async () => {
  const calls = [];
  const run = async (sql, params) => { calls.push([sql, params]); return [{ worker_id: 1 }]; };
  await writeWorkerStep(run, { workerId: 1, stepKey: 'oec', completedOn: null, actor: 'a@b', source: 'manual' });
  assert.match(calls[0][0], /INSERT INTO hr_worker_progress_steps/);
  assert.match(calls[0][0], /corrected_at=CASE/);
  assert.doesNotMatch(calls[0][0], /WHERE hr_worker_progress_steps\.completed_on IS NULL/);
  await writeWorkerStep(run, { workerId: 1, stepKey: 'training', startedOn: '2026-01-01', auto: true, source: 'case_inherit' });
  assert.match(calls[1][0], /WHERE hr_worker_progress_steps\.completed_on IS NULL\s+AND hr_worker_progress_steps\.corrected_at IS NULL/);
});

test('寫入層：進行中案件寫工人層再讀投影；已結案只改歷史列', async () => {
  const calls = [];
  const run = async (sql, params) => { calls.push(sql); return [{ id: 9 }]; };
  await writeCaseStep(run, { id: 5, worker_id: 7, status: 'open' },
    { stepKey: 'visa', completedOn: '2026-02-01', actor: 'a', source: 'manual' });
  assert.match(calls[0], /INSERT INTO hr_worker_progress_steps/);
  assert.match(calls[1], /INSERT INTO hr_application_steps/);
  calls.length = 0;
  await writeCaseStep(run, { id: 5, worker_id: 7, status: 'closed' },
    { stepKey: 'visa', completedOn: '2026-02-02', actor: 'a', source: 'manual' });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /INSERT INTO hr_application_steps/);
  assert.match(calls[0], /case_history_correction/);
  assert.doesNotMatch(calls[0], /hr_worker_progress_steps/);
});

test('建案投影只補空白列', async () => {
  let sql = '';
  const count = await projectWorkerStepsToCase(async text => { sql = text; return [{ step_key: 'oec' }]; },
    { caseId: 1, workerId: 2 });
  assert.equal(count, 1);
  assert.match(sql, /s\.started_on IS NULL AND s\.completed_on IS NULL/);
});

test('投影 trigger 補建缺列、只碰進行中案件；收斂 SQL 以工人層為準', () => {
  const trigger = STEPS_TRIGGER_SQL.join('\n');
  assert.match(trigger, /INSERT INTO hr_application_steps/);
  assert.match(trigger, /status<>'closed'/);
  assert.match(trigger, /ON CONFLICT\(case_id,step_key\) DO UPDATE/);
  assert.match(RECONCILE_PROJECTION_SQL, /^UPDATE hr_application_steps/);
  assert.match(RECONCILE_PROJECTION_SQL, /status<>'closed'/);
  assert.match(BACKFILL_STEPS_SQL, /'backfill'/);
});

test('backfill 水位：已套用就不再補資料（不復活更正／刪除）', async () => {
  const sql = [];
  const pool = { connect: async () => ({
    async query(text, params) {
      sql.push(text);
      if (/to_regclass/.test(text)) return { rows: [{ t: 'x' }] };
      if (/SELECT version FROM hr_migration_watermarks/.test(text)) {
        return { rows: [{ version: STEPS_SINGLE_SOURCE_WATERMARK.version }] };
      }
      if (/status_drift/.test(text)) return { rows: [{ status_drift: 0, step_drift: 0 }] };
      return { rows: [], rowCount: 0 };
    },
    release() {},
  }) };
  await syncWorkerStatusSchema(pool);
  assert.ok(!sql.includes(BACKFILL_STEPS_SQL), '水位已到版不重跑 backfill');
  assert.ok(!sql.includes(RECONCILE_PROJECTION_SQL), '水位已到版不重跑收斂');
  assert.ok(sql.some(text => /CREATE TRIGGER hr_worker_steps_sync_cases/.test(text)), 'trigger 仍確保存在');
});

test('保留政策：進行中案件相關永遠不刪、業務事實不在清單', () => {
  const byKey = Object.fromEntries(RETENTION_POLICY.map(policy => [policy.key, policy]));
  assert.match(byKey.case_activity.where, /c\.status='closed'/);
  assert.match(byKey.chat_messages.where, /c\.status='closed'/);
  assert.match(byKey.chat_messages.where, /MAX\(m2\.id\)/, '每房保留最新一則');
  assert.match(byKey.worker_log.where, /status<>'closed'/);
  assert.match(byKey.employer_log.where, /status<>'closed'/);
  assert.match(byKey.case_fee_reminder_log.where, /status<>'closed'/);
  assert.match(byKey.outbox_sent.where, /'sent','cancelled'/);
  assert.doesNotMatch(byKey.outbox_sent.where + byKey.outbox_failed.where, /pending|retry|processing/);
  assert.equal(byKey.admin_audit.days, 1825);
  assert.equal(byKey.chat_messages.days, 1095);
  for (const policy of RETENTION_POLICY) {
    assert.ok(!RETENTION_EXCLUDED.includes(policy.table), `${policy.table} 不該被清理`);
    assert.ok(policy.days >= 90, `${policy.key} 保留期過短`);
  }
  assert.match(retentionDeleteSql(byKey.inbox_read), /LIMIT \$2/);
  assert.match(retentionCountSql(byKey.inbox_read), /count\(\*\)/);
});

test('保留閘門：每月一次；第一次只計數，30 天後才刪', () => {
  const now = new Date('2026-12-22T00:00:00Z');
  assert.equal(retentionDue(null, now), true);
  assert.equal(retentionDue('2026-12-01T00:00:00Z', now), false);
  assert.equal(retentionDue('2026-11-01T00:00:00Z', now), true);
  assert.equal(retentionMode({ firstScanAt: null, now }), 'count');
  assert.equal(retentionMode({ firstScanAt: '2026-12-01T00:00:00Z', now }), 'count');
  assert.equal(retentionMode({ firstScanAt: '2026-11-01T00:00:00Z', now }), 'delete');
  assert.equal(retentionMode({ firstScanAt: '2026-11-01T00:00:00Z', now, forceDryRun: true }), 'count');
});

function fakeRetentionDb({ firstScanAt = null, lastCompletedAt = null } = {}) {
  const meta = new Map();
  if (firstScanAt) meta.set('retention_first_scan_at', firstScanAt);
  if (lastCompletedAt) meta.set('retention_last_completed_at', lastCompletedAt);
  const deletes = [];
  return {
    meta, deletes,
    async query(sql, params) {
      if (/CREATE INDEX/.test(sql)) return { rows: [] };
      if (/SELECT value FROM hr_system_meta/.test(sql)) {
        return { rows: meta.has(params[0]) ? [{ value: meta.get(params[0]) }] : [] };
      }
      if (/INSERT INTO hr_system_meta/.test(sql)) { meta.set(params[0], params[1]); return { rows: [] }; }
      if (/to_regclass/.test(sql)) return { rows: [{ t: 'x' }] };
      if (/^SELECT count/.test(sql)) return { rows: [{ n: 3 }] };
      if (/^DELETE FROM/.test(sql)) { deletes.push([sql, params]); return { rows: [], rowCount: 2 }; }
      return { rows: [] };
    },
  };
}

test('保留 job：第一次只計數並標記；滿 30 天後刪除且每表有上限', async () => {
  const db = fakeRetentionDb();
  const first = await runDataRetention({ db, now: new Date('2026-12-22T00:00:00Z'), env: {} });
  assert.equal(first.dryRun, 1);
  assert.equal(db.deletes.length, 0);
  assert.ok(db.meta.get('retention_first_scan_at'));
  assert.equal(first.processed, RETENTION_POLICY.length * 3);

  const db2 = fakeRetentionDb({ firstScanAt: '2026-11-01T00:00:00Z' });
  const second = await runDataRetention({ db: db2, now: new Date('2026-12-22T00:00:00Z'), env: {} });
  assert.equal(second.dryRun, 0);
  assert.equal(db2.deletes.length, RETENTION_POLICY.length);
  for (const [, params] of db2.deletes) assert.ok(params[1] <= 5000, '每表刪除上限');

  const gated = await runDataRetention({
    db: fakeRetentionDb({ firstScanAt: '2026-11-01T00:00:00Z', lastCompletedAt: '2026-12-20T00:00:00Z' }),
    now: new Date('2026-12-22T00:00:00Z'), env: {},
  });
  assert.equal(gated.skipped, 'monthly_gate');
  const off = await runDataRetention({ db: fakeRetentionDb(), env: { HR_DATA_RETENTION: 'off' } });
  assert.equal(off.skipped, 'off');
});

test('版本化遷移：註冊表對照水位、跑過跳過、失敗記歷史', async () => {
  const status = migrationRegistryStatus([
    { key: 'steps-single-source', version: '2026-12-22-worker-source-v1', appliedAt: '2026-12-22' },
    { key: 'tc-flashcard-merge', version: 'old', appliedAt: '2026-12-20' },
  ]);
  assert.equal(status.find(row => row.key === 'steps-single-source').state, 'applied');
  assert.equal(status.find(row => row.key === 'tc-flashcard-merge').state, 'outdated');
  assert.equal(status.find(row => row.key === 'tc-cert-record-backfill').state, 'pending');
  assert.ok(VERSIONED_MIGRATIONS.every(item => item.key && item.version));

  const calls = [];
  const run = async (sql, params) => {
    calls.push(sql);
    if (/SELECT version FROM hr_migration_watermarks/.test(sql)) return { rows: [{ version: '1' }] };
    return { rows: [] };
  };
  let ran = false;
  const skipped = await runVersionedMigration(run, { key: 'x', version: '1' }, async () => { ran = true; });
  assert.equal(skipped.skipped, true);
  assert.equal(ran, false);

  const calls2 = [];
  const run2 = async sql => { calls2.push(sql); return { rows: [] }; };
  await assert.rejects(
    runVersionedMigration(run2, { key: 'y', version: '1' }, async () => { throw Object.assign(new Error('boom'), { code: 'XX' }); }),
    /boom/);
  assert.ok(calls2.some(sql => /INSERT INTO hr_migration_history/.test(sql)), '失敗也記歷史');
});

test('接線：寫入入口不再雙寫、保留 job 與系統狀態頁同步', async () => {
  const [agencyWorkers, batch, approval, instrumentation, statusStore, statusUi] = await Promise.all([
    read('../src/app/api/hr/agency-workers/[id]/route.js'),
    read('../src/lib/hr-batch-steps-store.js'),
    read('../src/lib/hr-approval-date-sync.js'),
    read('../src/instrumentation-node.js'),
    read('../src/lib/hr-system-status-store.js'),
    read('../src/components/HrSystemStatus.jsx'),
  ]);
  assert.match(agencyWorkers, /writeWorkerStep\(client/);
  assert.doesNotMatch(agencyWorkers, /INSERT INTO hr_application_steps/);
  assert.match(batch, /writeWorkerStep\(client/);
  assert.doesNotMatch(batch, /INSERT INTO hr_application_steps/);
  assert.doesNotMatch(approval, /INSERT INTO hr_application_steps/);
  assert.match(instrumentation, /startDataRetentionJob/);
  assert.match(statusStore, /migrationRegistryStatus/);
  assert.match(statusStore, /retentionSummary/);
  assert.match(statusStore, /step_projection_drift/);
  // 三語同步：保留政策與遷移註冊表文案三語都有
  for (const text of ['資料保留政策', 'Data retention policy', 'Patakaran sa data retention',
    '版本化遷移註冊表', 'Versioned migration registry', 'Registry ng versioned migrations']) {
    assert.ok(statusUi.includes(text), `缺文案 ${text}`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canUpdateWorkflow, canTransition, workflowBlockReason } from '../src/lib/hr-case-flow.js';
import { entryGateClosedSql } from '../src/lib/hr-requirements.js';
import { cleanStepDetail } from '../src/lib/hr-worker-progress.js';
import { caseTaiwanAgencySql } from '../src/lib/hr-case-agency.js';
import { caseArrivedSql } from '../src/lib/hr-step-source.js';
import { writeWorkerStep } from '../src/lib/hr-step-source-store.js';

// Execute the actual handler branch with explicit DB/transport doubles. No auth
// bypass endpoint or artificial production response is added to the application.
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const mainSource = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
const workerSource = await readFile(new URL('../src/app/api/hr/agency-workers/[id]/route.js', import.meta.url), 'utf8');
const mainBranch = mainSource.slice(mainSource.indexOf("    if (body.type === 'workflow') {"), mainSource.indexOf("    if (!validId(body.id))", mainSource.indexOf("    if (body.type === 'workflow') {")));
const workerBranch = workerSource.slice(workerSource.indexOf("    if (body.type === 'status') {"), workerSource.indexOf("    return NextResponse.json({ error: '更新項目不正確。'"));
const stepBranch = workerSource.slice(workerSource.indexOf("    if (body.type === 'step' || body.type === 'steps') {"), workerSource.indexOf("    if (body.type === 'status') {"));

function fixture(fault = '', flags = {}) {
  let state = { caseStatus: 'scheduled', workerStatus: 'scheduled', stage: 'documents', step: null, activity: 0 };
  let transaction;
  const events = [];
  async function execute(sql, params = [], inside = false) {
    events.push(sql);
    if (sql === 'BEGIN') { transaction = structuredClone(state); return { rows: [] }; }
    if (sql === 'ROLLBACK') { transaction = undefined; return { rows: [] }; }
    if (sql === 'COMMIT') { state = transaction; transaction = undefined; return { rows: [] }; }
    const data = inside && transaction ? transaction : state;
    if (sql.includes('current_status')) return { rows: [{ current_status: data.caseStatus, case_status: 'open', worker_id: 7, agency_can_manage: true, gate_closed: false, documents_open: false, arrived: true, ...flags }] };
    if (sql.includes(' AS gate_closed')) return { rows: [{ gate_closed: false, documents_open: false }] };
    if (sql.includes('TEST_ARRIVED')) return { rows: [{ arrived: true }] };
    if (/^UPDATE hr_cases SET training_status/.test(sql)) { data.caseStatus = params[1]; return { rows: [] }; }
    if (sql.includes('INSERT INTO hr_worker_health_training') || sql.includes('UPDATE hr_worker_health_training SET')) {
      if (fault === 'worker-write' && sql.includes('training_status')) throw new Error('injected worker failure');
      if (params[1]) {
        data.workerStatus = params[1];
        // 模擬 DB trigger hr_sync_worker_health_to_cases：工作者層寫入投影到進行中案件
        // （盲點 15 後案件層唯讀投影，handler 不再手寫雙寫）。
        data.caseStatus = params[1];
      }
      return { rows: [] };
    }
    if (sql.includes('INSERT INTO hr_worker_progress_steps')) { data.step = 'worker'; return { rows: [] }; }
    if (sql.includes('INSERT INTO hr_application_steps')) { data.step = 'worker+case'; return { rows: [] }; }
    if (sql.includes('INSERT INTO hr_case_activity')) { data.activity++; return { rows: [] }; }
    if (sql === 'TEST_REFRESH_STAGE') {
      if (fault === 'stage') throw new Error('injected stage failure');
      data.stage = 'application'; return { rows: [] };
    }
    if (sql.includes('SELECT') && sql.includes('hr_workers')) return { rows: [{ id: 7, worker_id: 7 }] };
    throw new Error(`Unexpected SQL in regression double: ${sql}`);
  }
  const pool = { connect: async () => ({ query: (sql, params) => execute(sql, params, true), release: () => {} }) };
  const query = async (sql, params) => (await execute(sql, params)).rows;
  const refreshStage = async run => { await run('TEST_REFRESH_STAGE'); };
  const env = {
    body: { type: 'workflow', caseId: 1, workflowType: 'training', status: 'completed' },
    principal: { role: 'admin' }, actor: 'DEMO reviewer', workerId: 7, pool, query,
    NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) },
    clean: value => value || '', validId: value => Number(value) > 0,
    MEDICAL_STATUSES: new Set(['not_scheduled', 'scheduled', 'passed']),
    TRAINING_STATUSES: new Set(['not_scheduled', 'scheduled', 'in_progress', 'completed']),
    statusSetFor: () => new Set(['not_scheduled', 'scheduled', 'in_progress', 'completed']),
    canUpdateWorkflow, canTransition, workflowBlockReason, WORKFLOW_DENIED_MESSAGES: {},
    recordActivity: async () => { await query('INSERT INTO hr_case_activity'); },
    refreshCaseStage: async () => { await query('TEST_REFRESH_STAGE'); },
    refreshStage, refreshWorkerCases: async run => { await run('TEST_REFRESH_STAGE'); },
    workerHasArrived: async run => { await run('TEST_ARRIVED'); return true; },
    WORKER_PROGRESS_STEPS: [['visa', '簽證']], isValidDateText: () => true,
    canManageStep: () => true, OWNER_LABELS: {}, STEP_OWNERS: {},
    // route 直接用到的純函式，用真正的實作（不碰資料庫）。
    entryGateClosedSql, cleanStepDetail, caseTaiwanAgencySql, caseArrivedSql, writeWorkerStep,
    // 辦簽證前的 TDOS 檢查（另有專屬測試）；這裡視為已放行，專注測交易回滾。
    visaStepBlockedByTdos: async () => null,
    // 核准函日期同步（第三輪第 9 項）另有專屬測試；這裡視為無動作，專注測交易回滾。
    syncApprovalDateFromWorker: async () => false,
  };
  const run = branch => new AsyncFunction('env', `const {${Object.keys(env).join(',')}} = env; ${branch}`)(env);
  return { run, env, events, state: () => state };
}

for (const fault of ['worker-write', 'stage']) {
  test(`case workflow ${fault} failure must not partially commit`, async () => {
    const f = fixture(fault), before = structuredClone(f.state());
    await assert.rejects(f.run(mainBranch), /injected/);
    assert.deepEqual(f.state(), before);
  });
}
test('case workflow success commits status, worker mirror, activity and stage together', async () => {
  const f = fixture();
  assert.equal((await f.run(mainBranch)).status, 200);
  assert.deepEqual(f.state(), { caseStatus: 'completed', workerStatus: 'completed', stage: 'application', step: null, activity: 1 });
  assert.ok(f.events.includes('BEGIN') && f.events.includes('COMMIT'));
});
test('worker workflow stage failure rolls back worker and case updates', async () => {
  const f = fixture('stage'), before = structuredClone(f.state());
  f.env.body.type = 'status';
  await assert.rejects(f.run(workerBranch), /injected/);
  assert.deepEqual(f.state(), before);
});
test('worker step stage failure rolls back both levels and activity', async () => {
  const f = fixture('stage'), before = structuredClone(f.state());
  f.env.body = { type: 'step', stepKey: 'visa', startedOn: '2026-11-12', completedOn: '2026-11-13' };
  await assert.rejects(f.run(stepBranch), /injected/);
  assert.deepEqual(f.state(), before);
});
for (const [name, principal, flags, code] of [
  ['worker role denied', { role: 'worker' }, {}, 403],
  ['cross agency denied', { role: 'agency', agency_type: 'taiwan' }, { agency_can_manage: false }, 403],
  // 訓練的前置條件是「初審（三取二）通過」，不是全部必要文件核准。
  ['preliminary review not passed blocked', { role: 'admin' }, { gate_closed: true }, 409],
  // 訓練狀態現在可以自由更正（結訓已取證能改回），所以不再有「結訓後不能退回」的案例。
]) {
  test(`case workflow ${name} retains data`, async () => {
    const f = fixture('', flags), before = structuredClone(f.state());
    f.env.principal = principal;
    if (principal.role === 'agency') { f.env.body.workflowType = 'medical'; f.env.body.status = 'scheduled'; }
    if (flags.current_status) f.env.body.status = 'in_progress';
    assert.equal((await f.run(mainBranch)).status, code);
    assert.deepEqual(f.state(), before);
  });
}
test('case workflow training is not blocked by other unapproved documents once preliminary review passed', async () => {
  const f = fixture('', { documents_open: true, gate_closed: false });
  assert.equal((await f.run(mainBranch)).status, 200);
  assert.equal(f.state().caseStatus, 'completed');
});
test('both workflow entry points lock the worker before mutating status', () => {
  for (const branch of [mainBranch, workerBranch]) {
    const lock = branch.indexOf('FOR UPDATE');
    // 案件層唯讀投影（盲點 15）：第一個狀態寫入是工作者層，案件層靠 trigger。
    const write = Math.min(
      ...['INSERT INTO hr_worker_health_training', 'UPDATE hr_worker_health_training SET']
        .map(needle => branch.indexOf(needle)).filter(index => index >= 0));
    assert.ok(lock >= 0 && lock < write);
  }
});

// 系統盲點 3（readiness）與 7（錯誤現形）迴歸測試。
// 核心行為用真函式驗證；路由接線用原始碼斷言（無 DB 整合環境）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyError, errorEnvelope, logError, createDegradedTracker } from '../src/lib/hr-error.js';
import {
  checkReadiness, markMigrationsRunning, markMigrationsFinished,
  markMigrationsSkipped, getMigrationState, resetReadinessState,
} from '../src/lib/hr-readiness.js';
import { runMigrationSteps } from '../src/lib/migration-runner.js';

const err = (code, message = 'boom') => Object.assign(new Error(message), { code });
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ---- 盲點 7：依 code 分類，不猜基礎設施 ----

test('缺表/缺欄位（migration 事故形狀）→ db_schema，不說 PostgreSQL 未啟動', () => {
  for (const code of ['42P01', '42703', '42883']) {
    const classified = classifyError(err(code, 'column "source" does not exist'));
    assert.equal(classified.category, 'db_schema');
    assert.equal(classified.status, 503);
    assert.match(classified.message, /資料結構異常/);
    assert.doesNotMatch(classified.message, /PostgreSQL|未啟動/);
  }
});

test('只有連線類 code 才說連不上資料庫', () => {
  for (const code of ['ECONNREFUSED', 'ENOTFOUND', '08006', '57P03']) {
    const classified = classifyError(err(code));
    assert.equal(classified.category, 'db_connection', code);
    assert.match(classified.message, /連不上資料庫/);
  }
});

test('驗證/忙碌/逾時/衝突/約束各有分類；未知錯誤不下診斷', () => {
  assert.equal(classifyError(err('28P01')).category, 'db_auth');
  assert.equal(classifyError(err('53300')).category, 'db_busy');
  assert.equal(classifyError(err('57014')).category, 'db_timeout');
  assert.equal(classifyError(err('40P01')).category, 'db_conflict');
  assert.equal(classifyError(err('23505')).category, 'db_constraint');
  const unknown = classifyError(new Error('???'));
  assert.equal(unknown.category, 'unknown');
  assert.equal(unknown.code, null);
  assert.doesNotMatch(unknown.message, /PostgreSQL|資料庫/);
});

test('errorEnvelope 帶 category/code；unknown 用呼叫端 fallback', () => {
  const schema = errorEnvelope(err('42703'), { fallbackMessage: 'fallback' });
  assert.equal(schema.errorCategory, 'db_schema');
  assert.equal(schema.errorCode, '42703');
  assert.notEqual(schema.error, 'fallback');
  assert.equal(errorEnvelope(new Error('x'), { fallbackMessage: 'fallback' }).error, 'fallback');
});

test('logError 記 code + message（不只 error name），單行 JSON', () => {
  const lines = [];
  logError('hr_test_failed', err('42P01', 'relation "hr_x" does not exist'), { section: 'x' },
    { error: line => lines.push(line) });
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.event, 'hr_test_failed');
  assert.equal(parsed.code, '42P01');
  assert.equal(parsed.category, 'db_schema');
  assert.match(parsed.message, /does not exist/);
  assert.equal(parsed.section, 'x');
});

test('degraded tracker：同區塊只記一次，帶 category/code', () => {
  const tracker = createDegradedTracker();
  assert.equal(tracker.degraded, false);
  tracker.mark('enrollments', err('42703'));
  tracker.mark('enrollments', err('42P01'));
  tracker.mark('students', err('ECONNREFUSED'));
  assert.equal(tracker.degraded, true);
  assert.deepEqual(tracker.list(), [
    { section: 'enrollments', category: 'db_schema', code: '42703' },
    { section: 'students', category: 'db_connection', code: 'ECONNREFUSED' },
  ]);
});

// ---- 盲點 3：readiness ----

const okQuery = async () => ({ rows: [{ '?column?': 1 }] });

test('migration 未跑完（pending/running）→ not ready，即使 DB 通', async () => {
  resetReadinessState();
  let result = await checkReadiness({ queryFn: okQuery });
  assert.equal(result.ready, false);
  assert.equal(result.db, 'ok');
  assert.equal(result.migrations, 'pending');
  markMigrationsRunning();
  result = await checkReadiness({ queryFn: okQuery });
  assert.equal(result.ready, false);
  assert.equal(result.migrations, 'running');
});

test('migration 成功 + DB 通 → ready；DB 不通 → not ready', async () => {
  resetReadinessState();
  markMigrationsFinished({ ok: true, failed: [] });
  assert.equal((await checkReadiness({ queryFn: okQuery })).ready, true);
  const down = await checkReadiness({ queryFn: async () => { throw err('ECONNREFUSED'); } });
  assert.equal(down.ready, false);
  assert.equal(down.db, 'error');
  assert.equal(down.status, 'not_ready');
});

test('migration 失敗 → not ready，只回失敗步數不洩漏步驟名/message/code', async () => {
  resetReadinessState();
  markMigrationsFinished({ ok: false, failed: ['core', 'training-center'] });
  const result = await checkReadiness({ queryFn: okQuery });
  assert.equal(result.ready, false);
  assert.equal(result.migrations, 'failed');
  assert.equal(result.failedSteps, 2);
  const text = JSON.stringify(result);
  assert.doesNotMatch(text, /core|training-center|message|code/);
});

test('HR_STARTUP_MIGRATIONS=off（skipped）不擋 readiness，但狀態明說 skipped', async () => {
  resetReadinessState();
  markMigrationsSkipped();
  const result = await checkReadiness({ queryFn: okQuery });
  assert.equal(result.ready, true);
  assert.equal(result.migrations, 'skipped');
});

test('DB 查詢卡住 → 逾時視為不通，健康檢查不被拖住', async () => {
  resetReadinessState();
  markMigrationsFinished({ ok: true, failed: [] });
  const result = await checkReadiness({
    queryFn: () => new Promise(() => {}), timeoutMs: 20,
  });
  assert.equal(result.ready, false);
  assert.equal(result.db, 'error');
});

test('migration runner 透過 onResult 回報最近結果（成功與失敗）', async () => {
  const quiet = { log() {}, error() {} };
  const fakeDb = {
    connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }),
  };
  const results = [];
  assert.equal(await runMigrationSteps({
    db: fakeDb, steps: [['a', async () => {}]], log: quiet,
    onResult: result => results.push(result),
  }), true);
  assert.deepEqual(results, [{ ok: true, failed: [] }]);

  results.length = 0;
  assert.equal(await runMigrationSteps({
    db: fakeDb,
    steps: [['a', async () => {}], ['b', async () => { throw err('42703'); }]],
    attempts: 2, delayMs: 1, log: quiet,
    onResult: result => results.push(result),
  }), false);
  assert.deepEqual(results, [{ ok: false, failed: ['b'] }]);
});

// ---- 接線 ----

test('/api/health 公開、不觸發 migration、未就緒回 503', () => {
  const route = read('src/app/api/health/route.js');
  assert.match(route, /checkReadiness/);
  assert.match(route, /ready \? 200 : 503/);
  assert.doesNotMatch(route, /auth\(\)|ensureSchema|ensureTrainingCenterSchema/);
  assert.match(read('src/app/api/healthz/route.js'), /from '\.\.\/health\/route'/);
  // 啟動路徑要把結果寫進 readiness 狀態
  assert.match(read('src/lib/hr-migrations.js'), /markMigrationsFinished/);
  assert.match(read('src/instrumentation-node.js'), /markMigrationsSkipped/);
});

test('主 GET/訓練中心/學員課程 payload 帶 degraded，前端有橫幅', () => {
  assert.match(read('src/app/api/hr/route.js'), /degraded: degraded\.list\(\)/);
  assert.match(read('src/app/api/hr/training-center/route.js'), /degraded: degraded\.list\(\)/);
  assert.match(read('src/app/api/hr/learning/route.js'), /degraded: degraded\.list\(\)/);
  assert.match(read('src/components/HrMemberPortal.jsx'), /HrDegradedBanner degraded=\{data\.degraded\}/);
  assert.match(read('src/components/HrTrainingCenterWorkspace.jsx'), /HrDegradedBanner degraded=\{data\.degraded\}/);
  assert.match(read('src/components/HrWorkerTraining.jsx'), /HrDegradedBanner degraded=\{paceDegraded\}/);
});

test('誤導訊息已移除：主 GET 用分類 envelope', () => {
  const route = read('src/app/api/hr/route.js');
  assert.doesNotMatch(route, /請確認 PostgreSQL 已啟動/);
  assert.match(route, /errorEnvelope\(error/);
  assert.match(route, /logError\('hr_management_read_failed', error\)/);
});

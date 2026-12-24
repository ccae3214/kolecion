import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createMainGetMetrics,
  mainGetWarnDurationMs,
  mainGetWarnPayloadBytes,
  DEFAULT_MAIN_GET_WARN_DURATION_MS,
  DEFAULT_MAIN_GET_WARN_PAYLOAD_BYTES,
  MAIN_GET_METRICS_JOB_NAME,
} from '../src/lib/hr-main-get-metrics.js';
import { KNOWN_JOBS } from '../src/lib/hr-job-runs-store.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function harness({ env = {}, record } = {}) {
  let at = 1_000_000;
  const warns = [];
  const errors = [];
  const records = [];
  const metrics = createMainGetMetrics({
    windowMs: 60_000,
    now: () => at,
    env,
    logger: { warn: (...args) => warns.push(args), error: (...args) => errors.push(args) },
    record: record || (async summary => { records.push(summary); }),
  });
  return { metrics, warns, errors, records, advance: ms => { at += ms; } };
}

test('門檻 env：未設／無效用預設，有效值取整', () => {
  assert.equal(DEFAULT_MAIN_GET_WARN_DURATION_MS, 3000);
  assert.equal(DEFAULT_MAIN_GET_WARN_PAYLOAD_BYTES, 2 * 1024 * 1024);
  assert.equal(mainGetWarnDurationMs({}), 3000);
  assert.equal(mainGetWarnDurationMs({ HR_MAIN_GET_WARN_DURATION_MS: '' }), 3000);
  assert.equal(mainGetWarnDurationMs({ HR_MAIN_GET_WARN_DURATION_MS: 'abc' }), 3000);
  assert.equal(mainGetWarnDurationMs({ HR_MAIN_GET_WARN_DURATION_MS: '0' }), 3000);
  assert.equal(mainGetWarnDurationMs({ HR_MAIN_GET_WARN_DURATION_MS: '-5' }), 3000);
  assert.equal(mainGetWarnDurationMs({ HR_MAIN_GET_WARN_DURATION_MS: '1500.9' }), 1500);
  assert.equal(mainGetWarnPayloadBytes({}), 2 * 1024 * 1024);
  assert.equal(mainGetWarnPayloadBytes({ HR_MAIN_GET_WARN_PAYLOAD_BYTES: '1048576' }), 1048576);
  assert.equal(mainGetWarnPayloadBytes({ HR_MAIN_GET_WARN_PAYLOAD_BYTES: 'x' }), 2 * 1024 * 1024);
});

test('超門檻即時 warn（耗時／payload 分開標），等於門檻不 warn', () => {
  const { metrics, warns } = harness({ env: { HR_MAIN_GET_WARN_DURATION_MS: '1000', HR_MAIN_GET_WARN_PAYLOAD_BYTES: '100' } });
  metrics.recordSample({ durationMs: 1000, payloadBytes: 100 });
  assert.equal(warns.length, 0);
  metrics.recordSample({ durationMs: 1001, payloadBytes: 50 });
  assert.equal(warns.length, 1);
  assert.equal(warns[0][0], 'hr_main_get_warn');
  const payload = JSON.parse(warns[0][1]);
  assert.equal(payload.durationMs, 1001);
  assert.equal(payload.overDuration, true);
  assert.equal(payload.overPayload, false);
  assert.equal(payload.warnDurationMs, 1000);
  assert.equal(payload.warnPayloadBytes, 100);
});

test('warn 節流：同一分鐘只 warn 一次，下一窗可再 warn；被節流次數仍計入彙總', async () => {
  const h = harness({ env: { HR_MAIN_GET_WARN_DURATION_MS: '100' } });
  h.metrics.recordSample({ durationMs: 500, payloadBytes: 10 });
  h.advance(1000);
  h.metrics.recordSample({ durationMs: 600, payloadBytes: 10 });
  h.advance(1000);
  h.metrics.recordSample({ durationMs: 700, payloadBytes: 10 });
  assert.equal(h.warns.length, 1);
  h.advance(60_000);
  await h.metrics.recordSample({ durationMs: 800, payloadBytes: 10 });
  assert.equal(h.warns.length, 2);
  assert.equal(h.records.length, 1);
  assert.equal(h.records[0].warnSamples, 3);
});

test('彙總節流：窗內多請求不寫 DB，窗滿下一請求 flush 一筆 count/avg/max', async () => {
  const h = harness();
  h.metrics.recordSample({ durationMs: 100, payloadBytes: 1000 });
  h.advance(10_000);
  h.metrics.recordSample({ durationMs: 300, payloadBytes: 3000, notModified: true });
  h.advance(10_000);
  h.metrics.recordSample({ durationMs: 200, payloadBytes: 2000 });
  assert.equal(h.records.length, 0);
  h.advance(40_000); // 距窗起點剛好 60 秒
  await h.metrics.recordSample({ durationMs: 50, payloadBytes: 500 });
  assert.equal(h.records.length, 1);
  const [summary] = h.records;
  assert.equal(summary.count, 3);
  assert.equal(summary.avgDurationMs, 200);
  assert.equal(summary.maxDurationMs, 300);
  assert.equal(summary.avgPayloadBytes, 2000);
  assert.equal(summary.maxPayloadBytes, 3000);
  assert.equal(summary.notModified, 1);
  assert.equal(summary.warnSamples, 0);
  // detail 欄位上限 500 字，彙總 JSON 必須塞得下。
  assert.ok(JSON.stringify(summary).length <= 500);
  // 新窗只有剛才那一筆，未滿不 flush。
  h.advance(59_999);
  h.metrics.recordSample({ durationMs: 60, payloadBytes: 600 });
  assert.equal(h.records.length, 1);
});

test('payload bytes 由已序列化 text 算 UTF-8 byte length', async () => {
  const h = harness({ env: { HR_MAIN_GET_WARN_PAYLOAD_BYTES: '5' } });
  h.metrics.recordSample({ durationMs: 10, text: '中文' }); // 6 bytes
  assert.equal(h.warns.length, 1);
  assert.equal(JSON.parse(h.warns[0][1]).payloadBytes, 6);
  assert.equal(JSON.parse(h.warns[0][1]).overPayload, true);
  h.advance(60_000);
  await h.metrics.recordSample({ durationMs: 10, text: '{}' });
  assert.equal(h.records[0].maxPayloadBytes, 6);
});

test('記錄失敗不丟錯、不影響回應路徑，只 log error', async () => {
  const h = harness({
    record: async () => { throw Object.assign(new Error('boom'), { code: '42P01' }); },
  });
  h.metrics.recordSample({ durationMs: 100, payloadBytes: 100 });
  h.advance(60_000);
  await h.metrics.recordSample({ durationMs: 100, payloadBytes: 100 }); // 不 throw
  assert.deepEqual(h.errors, [['hr_main_get_metrics_record_failed', '42P01']]);
  // record 同步丟錯也一樣。
  const h2 = harness({ record: () => { throw new Error('sync boom'); } });
  h2.metrics.recordSample({ durationMs: 100, payloadBytes: 100 });
  h2.advance(60_000);
  await h2.metrics.recordSample({ durationMs: 100, payloadBytes: 100 });
  assert.deepEqual(h2.errors, [['hr_main_get_metrics_record_failed', 'sync boom']]);
});

test('量測本身失敗（now／text 異常）吞掉並 log，不丟錯', () => {
  const errors = [];
  const broken = createMainGetMetrics({
    now: () => { throw new Error('clock boom'); },
    env: {},
    logger: { warn: () => {}, error: (...args) => errors.push(args) },
    record: async () => {},
  });
  assert.equal(broken.recordSample({ durationMs: 1, payloadBytes: 1 }), null);
  assert.deepEqual(errors, [['hr_main_get_metrics_failed', 'clock boom']]);

  const h = harness();
  const evilText = { toString() { throw new Error('text boom'); } };
  assert.equal(h.metrics.recordSample({ durationMs: 1, text: evilText }), null);
  assert.deepEqual(h.errors, [['hr_main_get_metrics_failed', 'text boom']]);
});

test('接線：route 主 payload 記錄、env plumbing、系統狀態已知 job', () => {
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /recordMainGetSample\(\{ durationMs: performance\.now\(\) - startedAt, text, notModified \}\)/);
  assert.match(read('docker-compose.yml'), /HR_MAIN_GET_WARN_DURATION_MS/);
  assert.match(read('docker-compose.yml'), /HR_MAIN_GET_WARN_PAYLOAD_BYTES/);
  assert.match(read('.env.example'), /HR_MAIN_GET_WARN_DURATION_MS/);
  assert.match(read('.env.example'), /HR_MAIN_GET_WARN_PAYLOAD_BYTES/);
  assert.ok(KNOWN_JOBS.includes(MAIN_GET_METRICS_JOB_NAME));
});

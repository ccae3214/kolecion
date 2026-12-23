import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  backlogWarnAgeSeconds,
  DEFAULT_BACKLOG_WARN_AGE_SECONDS,
  getNotificationOutboxBacklog,
  runNotificationOutboxOnce,
} from '../src/lib/hr-outbox-job-store.js';
import { summarizeJobResult } from '../src/lib/hr-job-runs-store.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// 假 DB：只回積壓 aggregate 的列，其餘查詢回空。
function backlogDb(rows) {
  const calls = [];
  return {
    calls,
    query: async sql => {
      calls.push(sql);
      if (sql.includes('GROUP BY channel')) return { rows, rowCount: rows.length };
      return { rows: [], rowCount: 0 };
    },
  };
}

const quietLogger = () => {
  const warns = [];
  const errors = [];
  return { warns, errors, warn: (...args) => warns.push(args), error: (...args) => errors.push(args) };
};

test('積壓指標：分通道待送數與最老 age，總數與最老取彙總', async () => {
  const db = backlogDb([
    { channel: 'web', waiting: 3, oldest_age_seconds: 120 },
    { channel: 'email', waiting: 2, oldest_age_seconds: 3600 },
  ]);
  const backlog = await getNotificationOutboxBacklog(db);
  assert.equal(backlog.waiting, 5);
  assert.equal(backlog.oldestAgeSeconds, 3600);
  assert.deepEqual(backlog.byChannel.web, { waiting: 3, oldestAgeSeconds: 120 });
  assert.deepEqual(backlog.byChannel.email, { waiting: 2, oldestAgeSeconds: 3600 });
  // 只算待送（pending＋retry），processing 寄送中不算積壓；查詢走部分索引條件。
  assert.match(db.calls[0], /status IN \('pending','retry'\)/);
  assert.match(db.calls[0], /GROUP BY channel/);
  assert.match(db.calls[0], /MIN\(created_at\)/);
});

test('積壓指標：無待送時全為 0，兩通道都存在', async () => {
  const backlog = await getNotificationOutboxBacklog(backlogDb([]));
  assert.deepEqual(backlog, {
    waiting: 0,
    oldestAgeSeconds: 0,
    byChannel: {
      web: { waiting: 0, oldestAgeSeconds: 0 },
      email: { waiting: 0, oldestAgeSeconds: 0 },
    },
  });
});

test('告警門檻：未設／無效用預設 900 秒，有效值取整', () => {
  assert.equal(DEFAULT_BACKLOG_WARN_AGE_SECONDS, 900);
  assert.equal(backlogWarnAgeSeconds({}), 900);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '' }), 900);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: 'abc' }), 900);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '-5' }), 900);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '0' }), 900);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '600' }), 600);
  assert.equal(backlogWarnAgeSeconds({ HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '600.9' }), 600);
});

test('worker：最老 age 超門檻 log warn，指標攤平進結果（job_runs detail 存得到）', async () => {
  const logger = quietLogger();
  const result = await runNotificationOutboxOnce({
    db: backlogDb([{ channel: 'email', waiting: 4, oldest_age_seconds: 1800 }]),
    ensure: async () => {},
    dispatch: async () => ({ claimed: 0, sent: 0, retry: 0, failed: 0, cancelled: 0, configurationMissing: false }),
    env: {},
    logger,
    notify: async () => 1,
  });
  assert.equal(result.backlogAlerted, 1);
  assert.equal(result.backlogWaiting, 4);
  assert.equal(result.backlogOldestAgeSeconds, 1800);
  assert.equal(result.backlogEmailWaiting, 4);
  assert.equal(result.backlogWebWaiting, 0);
  assert.equal(result.backlogWarn, true);
  assert.equal(logger.warns.length, 1);
  assert.equal(logger.warns[0][0], 'hr_notification_outbox_backlog_warn');
  const payload = JSON.parse(logger.warns[0][1]);
  assert.equal(payload.backlogWaiting, 4);
  assert.equal(payload.warnAgeSeconds, 900);
  assert.equal(payload.byChannel.email.oldestAgeSeconds, 1800);
  // recordJobRun 的摘要只留數字／布林：攤平後積壓數字進得了 detail。
  const { detail } = summarizeJobResult(result);
  assert.equal(JSON.parse(detail).backlogOldestAgeSeconds, 1800);
  assert.equal(JSON.parse(detail).backlogWarn, true);
});

test('worker：age 在門檻內（含等於門檻）不 warn；自訂門檻生效', async () => {
  const logger = quietLogger();
  const base = {
    ensure: async () => {},
    dispatch: async () => ({ claimed: 1, sent: 1, configurationMissing: false }),
    logger,
    notify: async () => 1,
  };
  const atThreshold = await runNotificationOutboxOnce({
    ...base, db: backlogDb([{ channel: 'web', waiting: 1, oldest_age_seconds: 900 }]), env: {},
  });
  assert.equal(atThreshold.backlogWarn, false);
  const custom = await runNotificationOutboxOnce({
    ...base,
    db: backlogDb([{ channel: 'web', waiting: 1, oldest_age_seconds: 601 }]),
    env: { HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS: '600' },
  });
  assert.equal(custom.backlogWarn, true);
  assert.equal(logger.warns.length, 1);
  assert.equal(JSON.parse(logger.warns[0][1]).warnAgeSeconds, 600);
});

test('worker：設定缺失（skipped）仍量測積壓並告警', async () => {
  const logger = quietLogger();
  const result = await runNotificationOutboxOnce({
    db: backlogDb([{ channel: 'web', waiting: 2, oldest_age_seconds: 7200 }]),
    ensure: async () => {},
    dispatch: async () => ({ claimed: 0, sent: 0, configurationMissing: true }),
    env: {},
    logger,
  });
    notify: async () => 1,
  assert.equal(result.skipped, 'configuration_missing');
  assert.equal(result.backlogWaiting, 2);
  assert.equal(result.backlogWarn, true);
  assert.equal(logger.warns.length, 1);
});

test('worker：積壓量測失敗不擋 job，回傳 dispatch 結果並 log error', async () => {
  const logger = quietLogger();
  const result = await runNotificationOutboxOnce({
    db: { query: async () => { throw Object.assign(new Error('boom'), { code: '42P01' }); } },
    ensure: async () => {},
    dispatch: async () => ({ claimed: 2, sent: 2, configurationMissing: false }),
    env: {},
    logger,
  });
  assert.equal(result.sent, 2);
  assert.equal(result.backlogWaiting, undefined);
  assert.deepEqual(logger.errors, [['hr_notification_outbox_backlog_check_failed', '42P01']]);
});

test('積壓部分索引與 env plumbing 存在', () => {
  assert.match(read('src/lib/hr-notifications.js'), /hr_notification_outbox_backlog/);
  assert.match(read('docker-compose.yml'), /HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS/);
  assert.match(read('.env.example'), /HR_NOTIFICATION_OUTBOX_BACKLOG_WARN_AGE_SECONDS/);
  assert.match(read('src/lib/hr-outbox-job-store.js'), /outbox_backlog/);
  assert.match(read('src/lib/hr-member-notices.js'), /outbox_backlog: \['admin'\]/);
});

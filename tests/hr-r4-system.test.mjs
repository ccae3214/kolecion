import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { recordJobRun, summarizeJobResult } from '../src/lib/hr-job-runs-store.js';
import { runNotificationOutboxOnce } from '../src/lib/hr-outbox-job-store.js';
import { createRateLimiter, HANDOFF_START_LIMIT } from '../src/lib/hr-rate-limit.js';
import { trainingCenterDeleteBlockers, loadTrainingCenterDeleteBlockers } from '../src/lib/hr-member-trash.js';
import { normalizeAdminAuditFilters, buildAdminAuditQuery } from '../src/lib/hr-admin-audit-core.js';
import { recordLastLogin } from '../src/lib/hr-last-login-store.js';
import { backupSummary, DRIFT_CHECKS, documentVersionInventory, getSystemStatus } from '../src/lib/hr-system-status-store.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = path => existsSync(new URL(`../${path}`, import.meta.url));

function fakeDb() {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO hr_job_runs')) return { rows: [{ id: 7 }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  };
}

test('job 執行紀錄：成功記 sent 數、失敗記 error_code 並照丟、略過記 skipped', async () => {
  const db = fakeDb();
  const result = await recordJobRun('expiry-reminders', async () => ({ sent: 3 }), { db });
  assert.deepEqual(result, { sent: 3 });
  const update = db.calls.find(call => call.sql.includes('UPDATE hr_job_runs'));
  assert.equal(update.params[1], 'success');
  assert.equal(update.params[3], 3);

  const failDb = fakeDb();
  await assert.rejects(
    recordJobRun('tc-reminders', async () => { throw Object.assign(new Error('boom'), { code: 'ECONNREFUSED' }); }, { db: failDb }),
    /boom/);
  const failUpdate = failDb.calls.find(call => call.sql.includes('UPDATE hr_job_runs'));
  assert.equal(failUpdate.params[1], 'failed');
  assert.equal(failUpdate.params[5], 'ECONNREFUSED');

  const skipDb = fakeDb();
  await recordJobRun('schedule-reminders', async () => ({ skipped: 'outside_window', sent: 0 }), { db: skipDb });
  assert.equal(skipDb.calls.find(call => call.sql.includes('UPDATE hr_job_runs')).params[1], 'skipped');
});

test('job 結果摘要只留數字與 skipped，不存訊息內容', () => {
  assert.deepEqual(summarizeJobResult(5), { sent: 5, detail: '' });
  const summary = summarizeJobResult({ claimed: 2, sent: 1, retry: 1, note: '私人訊息' });
  assert.equal(summary.sent, 1);
  assert.ok(!summary.detail.includes('私人訊息'));
  assert.equal(summarizeJobResult(undefined).sent, null);
});

test('outbox 重試 job：dispatch 到期通知，設定缺失記 skipped', async () => {
  const db = { query: async () => ({ rows: [], rowCount: 0 }) };
  const counts = await runNotificationOutboxOnce({
    db, ensure: async () => {},
    dispatch: async (pool, options) => {
      assert.equal(options.limit, 20);
      return { claimed: 2, sent: 2, retry: 0, failed: 0, cancelled: 0, configurationMissing: false };
    },
  });
  assert.equal(counts.sent, 2);
  const missing = await runNotificationOutboxOnce({
    db, ensure: async () => {},
    dispatch: async () => ({ claimed: 0, sent: 0, configurationMissing: true }),
  });
  assert.equal(missing.skipped, 'configuration_missing');
  // 正式環境有執行者：instrumentation 啟動 outbox job
  assert.match(read('src/instrumentation-node.js'), /startNotificationOutboxJob/);
});

test('TC 提醒單一驅動：行程 job 有、到期 job 沒有', () => {
  assert.match(read('src/lib/hr-schedule-reminders-store.js'), /sendTcReminders/);
  assert.ok(!read('src/lib/hr-expiry-reminders-store.js').includes('sendTcReminders'));
});

test('啟動 data-fix 三支加水位只跑一次，reopen 不復活已還原後手動結案', () => {
  const migrations = read('src/lib/hr-migrations.js');
  for (const key of ['data-fix:hide-taiwan-agency-steps', 'data-fix:close-cases-of-cancelled-orders', 'data-fix:reopen-auto-closed-not-arrived']) {
    assert.ok(migrations.includes(`runDataFixOnce('${key}'`), key);
  }
  assert.match(migrations, /position\('工人尚未入境，案件還原為已錄用' IN c\.notes\)=0/);
  assert.match(migrations, /\['job-runs', \(\) => ensureJobRunsSchema\(pool\)\]/);
  assert.match(migrations, /recordJobOutcome\('startup-migrations'/);
});

test('永久刪除訓練中心攔截：有中心資料就擋，沒資料不擋', async () => {
  assert.deepEqual(trainingCenterDeleteBlockers({ hr_tc_courses: 2, hr_chat_rooms: 1 }), ['課程', '聊天室']);
  assert.deepEqual(trainingCenterDeleteBlockers({}), []);
  const client = {
    query: async (sql, params) => {
      if (sql.includes('to_regclass')) return { rows: [{ t: params[0] }] };
      if (sql.includes('hr_tc_classes')) return { rows: [{ n: 3 }] };
      return { rows: [{ n: 0 }] };
    },
  };
  assert.deepEqual(await loadTrainingCenterDeleteBlockers(client, 42), ['班別']);
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /loadTrainingCenterDeleteBlockers\(client,id\)/);
  assert.match(route, /target\.role==='training_center'&&!target\.training_center_id/);
});

test('LINE 交接 start 限速：同 IP 超過上限擋下，視窗過後恢復', () => {
  const limiter = createRateLimiter({ limit: 3, windowMs: 1000 });
  const now = 100000;
  assert.equal(limiter.allow('1.2.3.4', now), true);
  assert.equal(limiter.allow('1.2.3.4', now + 1), true);
  assert.equal(limiter.allow('1.2.3.4', now + 2), true);
  assert.equal(limiter.allow('1.2.3.4', now + 3), false);
  assert.equal(limiter.allow('5.6.7.8', now + 3), true, '不同 IP 不受影響');
  assert.equal(limiter.allow('1.2.3.4', now + 1001), true, '視窗過後恢復');
  assert.equal(limiter.allow('', now), true, '拿不到 IP 不擋');
  assert.ok(HANDOFF_START_LIMIT >= 20, '共用網路整班登入要夠用');
  const route = read('src/app/api/hr/line-handoff/start/route.js');
  assert.match(route, /handoffStartLimiter\.allow\(ip\)/);
  assert.match(route, /status: 429/);
});

test('死碼刪減：檔案不存在、套件移除、rich menu 啟動清理移除', () => {
  for (const path of [
    'src/lib/security.js', 'src/app/api/csrf/route.js', 'src/components/ContactModal.jsx',
    'src/components/VideoModal.jsx', 'src/lib/linePostgres.js', 'src/lib/hr-line-rich-menu-cleanup.js',
    'public/line-rich-menus/admin.png', 'public/line-rich-menus/training-center.png',
  ]) assert.equal(exists(path), false, path);
  const pkg = JSON.parse(read('package.json'));
  for (const name of ['framer-motion', 'recharts', 'express']) {
    assert.equal(pkg.dependencies[name], undefined, name);
  }
  assert.ok(!read('src/instrumentation-node.js').includes('RichMenu'));
  const compose = read('docker-compose.yml');
  assert.ok(!compose.includes('HR_CALL_LINE_NOTIFY'));
  assert.ok(!compose.includes('HR_CHAT_LINE_NOTIFY'));
  assert.ok(!read('src/components/HrMemberPortal.jsx').includes('圖文選單'));
});

test('補四個索引', () => {
  assert.match(read('src/lib/hr-training-center.js'), /hr_tc_enrollments_class ON hr_tc_enrollments\(class_id, worker_id\)/);
  assert.match(read('src/lib/hr-training-center.js'), /hr_flashcard_progress_next_review/);
  assert.match(read('src/lib/hr-inbox-store.js'), /hr_inbox_member_unread/);
  assert.match(read('src/lib/hr-notifications.js'), /hr_notification_outbox_status/);
});

test('管理員操作紀錄搜尋分頁：q 跳脫、before 游標、多抓一筆判 hasMore', () => {
  const filters = normalizeAdminAuditFilters(new URLSearchParams('q=王%25小_明&before=123'));
  assert.equal(filters.beforeId, 123);
  const { sql, params, limit } = buildAdminAuditQuery(filters);
  assert.match(sql, /id<\$1/);
  assert.match(sql, /summary ILIKE \$2/);
  assert.equal(params[1], '%王\\%小\\_明%');
  assert.equal(params[2], limit + 1);
  const route = read('src/app/api/hr/admin-audit/route.js');
  assert.match(route, /hasMore: rows\.length > limit/);
  assert.match(read('src/components/HrAdminActivityLog.jsx'), /adminSearchPlaceholder/);
});

test('最後登入：LINE 優先、email 次之，登入事件有寫入', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return { rowCount: sql.includes('line_user_id') ? 1 : 0 }; } };
  assert.equal(await recordLastLogin({ lineUserId: 'U123', email: 'a@example.com' }, { db }), 1);
  assert.equal(calls.length, 1, 'LINE 命中就不查 email');
  const emailDb = { query: async (sql, params) => { calls.push({ sql, params }); return { rowCount: 1 }; } };
  assert.equal(await recordLastLogin({ email: ' A@Example.com ' }, { db: emailDb }), 1);
  assert.equal(calls.at(-1).params[0], 'a@example.com');
  assert.match(read('src/auth.js'), /recordLastLogin/);
  assert.match(read('src/lib/hr-access.js'), /LAST_LOGIN_COLUMN_SQL/);
  assert.match(read('src/app/api/hr/route.js'), /m\.last_login_at/);
  assert.match(read('src/components/HrManagement.jsx'), /最後登入/);
});

test('系統狀態：備份時間來源順序與未設定、漂移檢查清單、API 只給管理員', async () => {
  const noMeta = { query: async () => { throw new Error('no table'); } };
  assert.deepEqual(await backupSummary(noMeta, { env: {} }),
    { configured: false, lastBackupAt: null, detail: '', source: null, sizeBytes: null, durationMs: null });
  const fromEnv = await backupSummary(noMeta, { env: { HR_LAST_BACKUP_AT: '2026-12-22T00:00:00Z' } });
  assert.equal(fromEnv.source, 'env');
  const withMeta = { query: async () => ({ rows: [{ key: 'last_backup_at', value: '2026-12-22T01:00:00Z', detail: 'kolecion_db.dump', updated_at: null }] }) };
  const fromRecord = await backupSummary(withMeta, { env: {} });
  assert.equal(fromRecord.source, 'record');
  assert.equal(fromRecord.lastBackupAt, '2026-12-22T01:00:00Z');
  assert.ok(DRIFT_CHECKS.length >= 5);
  assert.ok(DRIFT_CHECKS.every(([, sql]) => /count\(\*\)/.test(sql) && !/UPDATE|DELETE|INSERT/.test(sql)), '漂移檢查只計數不改資料');
  const route = read('src/app/api/hr/system-status/route.js');
  assert.match(route, /principal\?\.role !== 'admin'/);
  assert.match(read('scripts/backup-db.mjs'), /last_backup_at/);
});

test('文件舊版本盤點 dry-run：被取代定義、筆數／bytes／年份／比例，只查不刪', async () => {
  const calls = [];
  const db = {
    query: async sql => {
      calls.push(sql);
      // pg 的 bigint SUM 回字串，盤點要自己轉數字。
      if (sql.includes('GROUP BY year')) return { rows: [
        { year: 2025, n: 2, bytes: '3000000' },
        { year: 2026, n: 3, bytes: '1000000' },
      ] };
      return { rows: [{
        total_count: 20, total_bytes: '16000000',
        superseded_count: 5, superseded_bytes: '4000000',
        superseded_returned: 3, superseded_unreviewed: 2, superseded_missing_file: 1,
      }] };
    },
  };
  const inventory = await documentVersionInventory(db);
  assert.equal(inventory.dryRun, true);
  assert.equal(inventory.totalCount, 20);
  assert.equal(inventory.totalBytes, 16000000);
  assert.equal(inventory.supersededCount, 5);
  assert.equal(inventory.supersededBytes, 4000000);
  assert.equal(inventory.supersededReturned, 3);
  assert.equal(inventory.supersededUnreviewed, 2);
  assert.equal(inventory.supersededMissingFile, 1);
  assert.equal(inventory.supersededSharePercent, 25);
  assert.deepEqual(inventory.byYear, [
    { year: 2025, count: 2, bytes: 3000000 },
    { year: 2026, count: 3, bytes: 1000000 },
  ]);
  // 定義依據：同 requirement 非最新版（version_number < 該組 MAX），
  // 且未核准（reviews.decision 非 'approved'，含退回與無 review 列）；
  // 大小用 size_bytes，年份以 Asia/Taipei 計。
  const sql = calls.join('\n');
  assert.match(sql, /s\.version_number < MAX\(s\.version_number\) OVER \(PARTITION BY s\.requirement_id\)/);
  assert.match(sql, /v\.decision IS DISTINCT FROM 'approved'/);
  assert.match(sql, /FROM hr_document_reviews/);
  assert.match(sql, /COALESCE\(f\.size_bytes, 0\)/);
  assert.match(sql, /EXTRACT\(YEAR FROM created_at AT TIME ZONE 'Asia\/Taipei'\)/);
  assert.ok(!/DELETE|UPDATE|INSERT/.test(sql), 'dry-run 只盤點，不刪不改');
  // 狀態頁明示 dry-run 只盤點不刪除，並顯示盤點區塊。
  const page = read('src/components/HrSystemStatus.jsx');
  assert.match(page, /文件舊版本盤點（dry-run，只盤點不刪除）/);
  assert.match(page, /data\.documentVersions/);
  assert.match(page, /docNoSuperseded/);
});

test('文件舊版本盤點：總量為 0 時比例回 null，表不存在降級 null 不整頁失敗', async () => {
  const emptyDb = {
    query: async sql => (sql.includes('GROUP BY year')
      ? { rows: [] }
      : { rows: [{ total_count: 0, total_bytes: '0', superseded_count: 0, superseded_bytes: '0',
          superseded_returned: 0, superseded_unreviewed: 0, superseded_missing_file: 0 }] }),
  };
  const empty = await documentVersionInventory(emptyDb);
  assert.equal(empty.supersededSharePercent, null);
  assert.deepEqual(empty.byYear, []);
  // 所有查詢都爆（表還沒建）時，settle 讓 documentVersions 回 null 並記進 errors。
  const noTables = { query: async () => { throw new Error('relation does not exist'); } };
  const status = await getSystemStatus({ db: noTables, env: {} });
  assert.equal(status.documentVersions, null);
  assert.ok(status.errors.includes('documentVersions'));
});

// 真 PostgreSQL 整合測試（系統盲點 11）：舊 schema fixture → startup migrations 跑兩次。
// 只在明確啟用時執行，避免本機 test:hr 誤連開發/正式資料庫：
//   HR_MIGRATION_INTEGRATION=1 DATABASE_URL=postgresql://.../kolecion_test npm run test:migrations:integration
// CI 的 migration-integration job 會提供 postgres:16 service 並設定上述環境變數。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const enabled = process.env.HR_MIGRATION_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

function assertSafeTestDatabase() {
  const url = new URL(process.env.DATABASE_URL);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  assert.match(database, /(^|_)(test|integration|ci)($|_)/i,
    `拒絕在非測試資料庫跑整合測試：${database}（名稱需含 test/integration/ci）`);
}

test('舊 schema 升級：startup migrations 跑兩次冪等且資料保留', { skip: enabled ? false : '未設定 HR_MIGRATION_INTEGRATION=1 與 DATABASE_URL' }, async () => {
  assertSafeTestDatabase();
  const [{ default: pool }, { runStartupMigrations }, { resetMigrationJobs }] = await Promise.all([
    import('../src/lib/db.js'),
    import('../src/lib/hr-migrations.js'),
    import('../src/lib/migrate-once.js'),
  ]);
  try {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    const fixture = readFileSync(new URL('./fixtures/legacy-schema.sql', import.meta.url), 'utf8');
    await pool.query(fixture);

    resetMigrationJobs();
    assert.equal(await runStartupMigrations({ attempts: 1, delayMs: 1 }), true, '第一次 startup migrations 應全部成功');

    const columns = (await pool.query(
      `SELECT table_name || '.' || column_name AS name FROM information_schema.columns
       WHERE table_schema = 'public'`,
    )).rows.map(row => row.name);
    for (const expected of [
      'hr_workers.resume_profile', 'hr_workers.taiwan_sim_number', 'hr_workers.agency_id',
      'hr_employers.employer_profile', 'hr_employers.agency_id',
      'hr_cases.assigned_member_id', 'hr_cases.closed_at', 'hr_cases.medical_status', 'hr_cases.training_status',
      'hr_application_steps.detail', 'hr_application_steps.source', 'hr_application_steps.corrected_at',
      'hr_worker_progress_steps.detail', 'hr_worker_progress_steps.source', 'hr_worker_progress_steps.corrected_at',
      'hr_worker_documents.worker_id', 'hr_members.admin_scope',
    ]) assert.ok(columns.includes(expected), `缺少欄位 ${expected}`);

    const tables = (await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    )).rows.map(row => row.table_name);
    for (const expected of [
      'hr_agencies', 'hr_members', 'hr_job_orders', 'hr_chat_rooms', 'hr_worker_documents',
      'hr_case_certifications', 'hr_document_submissions', 'hr_agency_certifications',
    ]) assert.ok(tables.includes(expected), `缺少資料表 ${expected}`);
    assert.ok(!tables.includes('hr_case_requirements'), '舊 hr_case_requirements 應已搬移為 hr_worker_documents');

    // 舊資料保留：雇主/工作者/案件、UMID 改名 National ID 且日期與備註不遺失。
    assert.equal((await pool.query('SELECT name FROM hr_workers WHERE id = 1')).rows[0].name, 'Legacy Worker');
    assert.equal((await pool.query('SELECT case_number FROM hr_cases WHERE id = 1')).rows[0].case_number, 'LEGACY-001');
    const nationalId = (await pool.query(
      `SELECT label, started_on::text AS started_on, completed_on::text AS completed_on, note
       FROM hr_application_steps WHERE case_id = 1 AND step_key = 'national_id'`,
    )).rows[0];
    assert.deepEqual(nationalId, {
      label: 'National ID', started_on: '2025-01-02', completed_on: '2025-01-03', note: 'legacy umid note',
    });
    assert.equal((await pool.query(
      `SELECT count(*)::int AS n FROM hr_application_steps WHERE step_key = 'umid'`,
    )).rows[0].n, 0);

    // 已核准 TDOS 文件轉成 tdos 進度；舊護照文件搬到工作者層且上傳紀錄保留。
    const tdos = (await pool.query(
      `SELECT completed_on::text AS completed_on, source FROM hr_worker_progress_steps
       WHERE worker_id = 1 AND step_key = 'tdos'`,
    )).rows[0];
    assert.deepEqual(tdos, { completed_on: '2025-02-01', source: 'tdos_document' });
    assert.equal((await pool.query(
      `SELECT worker_id FROM hr_worker_documents WHERE name = '新護照'`,
    )).rows[0].worker_id, '1');
    assert.equal((await pool.query(
      `SELECT filename FROM hr_document_submissions WHERE requirement_id = 2`,
    )).rows[0].filename, 'passport.pdf');

    const counts = async () => ({
      steps: (await pool.query('SELECT count(*)::int AS n FROM hr_application_steps')).rows[0].n,
      documents: (await pool.query('SELECT count(*)::int AS n FROM hr_worker_documents')).rows[0].n,
      submissions: (await pool.query('SELECT count(*)::int AS n FROM hr_document_submissions')).rows[0].n,
      workers: (await pool.query('SELECT count(*)::int AS n FROM hr_workers')).rows[0].n,
    });
    const before = await counts();

    // 模擬重啟：清掉 migrateOnce 記錄後再跑一次，結果應冪等、筆數不膨脹。
    resetMigrationJobs();
    assert.equal(await runStartupMigrations({ attempts: 1, delayMs: 1 }), true, '第二次 startup migrations 應全部成功');
    assert.deepEqual(await counts(), before);
  } finally {
    await pool.end();
  }
});

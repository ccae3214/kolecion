import test from 'node:test';
import assert from 'node:assert/strict';
import { backupFileName, backupsToPrune, detectCompose, isSafeDbName, parseDatabaseExists, parseEnvFile, resolveBackupDatabases, resolveDbConfig } from '../scripts/db-backup-lib.mjs';

test('parseEnvFile reads KEY=VALUE, ignores comments/blank lines and strips quotes', () => {
  const env = parseEnvFile('# comment\r\nPOSTGRES_USER=app\r\n\r\nexport POSTGRES_DB="saas_prod"\nBAD LINE\nQUOTED=\'x y\'\n');
  assert.deepEqual(env, { POSTGRES_USER: 'app', POSTGRES_DB: 'saas_prod', QUOTED: 'x y' });
});

test('resolveDbConfig: environment beats .env beats the docker-compose defaults', () => {
  assert.deepEqual(resolveDbConfig({}, ''), { user: 'postgres', db: 'kolecion_db' });
  assert.deepEqual(resolveDbConfig({}, 'POSTGRES_USER=fileuser\nPOSTGRES_DB=filedb'), { user: 'fileuser', db: 'filedb' });
  assert.deepEqual(resolveDbConfig({ POSTGRES_DB: 'envdb' }, 'POSTGRES_USER=fileuser\nPOSTGRES_DB=filedb'), { user: 'fileuser', db: 'envdb' });
});

test('resolveBackupDatabases can omit an unavailable optional database without changing the configured name', () => {
  assert.deepEqual(resolveBackupDatabases('kolecion_db', 'saas_demo_content'), ['kolecion_db', 'saas_demo_content']);
  assert.deepEqual(resolveBackupDatabases('kolecion_db', 'saas_demo_content', true), ['kolecion_db']);
  assert.deepEqual(resolveBackupDatabases('kolecion_db', ''), ['kolecion_db']);
});

test('isSafeDbName only accepts plain lowercase names', () => {
  for (const ok of ['restore_tmp', 'a', 'restore_0501']) assert.equal(isSafeDbName(ok), true, ok);
  for (const bad of ['', 'Restore', '1abc', 'a-b', 'a b', 'a;drop', 'x'.repeat(64), null, undefined]) assert.equal(isSafeDbName(bad), false, String(bad));
});

test('backupFileName uses zero-padded local time', () => {
  assert.equal(backupFileName('kolecion_db', new Date(2026, 10, 6, 3, 4, 5)), 'kolecion_db_20261106-030405.dump');
});

test('backupsToPrune keeps the newest N and never touches other files', () => {
  const names = [
    'kolecion_db_20261101-030000.dump', 'kolecion_db_20261103-030000.dump', 'kolecion_db_20261102-030000.dump',
    'kolecion_db_20261104-030000.dump', 'kolecion_db_20261104-030000.dump.partial', 'other_db_20250101-000000.dump', 'notes.txt', 'backup.log',
  ];
  assert.deepEqual(backupsToPrune(names, 'kolecion_db', 2), ['kolecion_db_20261101-030000.dump', 'kolecion_db_20261102-030000.dump']);
  assert.deepEqual(backupsToPrune(names, 'kolecion_db', 10), []);
  // keep is never allowed to drop below one backup.
  assert.equal(backupsToPrune(names, 'kolecion_db', 0).length, 3);
  assert.equal(backupsToPrune(names, 'kolecion_db', 'abc').length, 3);
});

test('detectCompose prefers `docker compose`, falls back to docker-compose, honours an override', () => {
  assert.deepEqual(detectCompose(() => true), ['docker', 'compose']);
  assert.deepEqual(detectCompose(command => command[0] === 'docker-compose'), ['docker-compose']);
  assert.equal(detectCompose(() => false), null);
  assert.deepEqual(detectCompose(() => false, 'podman compose'), ['podman', 'compose']);
});

test('parseDatabaseExists：只有「檢查成功且確定不存在」才回 false，檢查失敗回 null（不能當成不存在而跳過）', () => {
  assert.equal(parseDatabaseExists({ status: 0, stdout: '1\n' }), true);
  assert.equal(parseDatabaseExists({ status: 0, stdout: '' }), false);
  assert.equal(parseDatabaseExists({ status: 0, stdout: '  \n' }), false);
  assert.equal(parseDatabaseExists({ status: 1, stdout: '' }), null);
  assert.equal(parseDatabaseExists({ status: null, stdout: undefined }), null);
  assert.equal(parseDatabaseExists(), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main } from '../scripts/restore-db.mjs';

const env = { DOCKER_COMPOSE_CMD: 'fixture compose', POSTGRES_USER: 'postgres', POSTGRES_DB: 'restore_live', DEMO_NOTES_DATABASE_NAME: 'restore_notes' };
async function fixture(t, failure = '') {
  const dir = await mkdtemp(path.join(tmpdir(), 'restore-safety-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'fixture.dump');
  await writeFile(file, 'archive fixture');
  const calls = [];
  return { file, calls, run: db => main([file, ...(db ? ['--db', db] : [])], { env, execute: async args => {
    calls.push(args);
    assert.ok(!args.some(arg => /\bDROP\b/i.test(arg)));
    if (failure && args.some(arg => arg.includes(failure))) throw new Error('mock failure');
  } }) };
}

test('restore rejects protected or non-dedicated databases without executing any command', async t => {
  const { run, calls } = await fixture(t);
  for (const name of ['restore_live','restore_notes','postgres','restore_','restore_bad-name','existing_demo']) await assert.rejects(run(name), /只接受/);
  assert.deepEqual(calls, []);
});

test('invalid archive does not create a database', async t => {
  const { run, calls } = await fixture(t, '--file=/dev/null');
  await assert.rejects(run('restore_test'), /沒有建立/);
  assert.equal(calls.length, 1);
});

test('same-name CREATE failure cannot proceed to restore or delete', async t => {
  const { run, calls } = await fixture(t, 'CREATE DATABASE');
  await assert.rejects(run('restore_in_use'), /沒有執行還原/);
  assert.equal(calls.length, 2);
});

test('restore failure is reported and never automatically deletes anything', async t => {
  const { run, calls } = await fixture(t, '--single-transaction');
  await assert.rejects(run('restore_partial'), /保留供檢查/);
  assert.equal(calls.length, 3);
});

test('default targets are unique and restored atomically', async t => {
  const { run, calls } = await fixture(t);
  await run(); await run();
  const names = [calls[2],calls[5]].map(args => args[args.indexOf('-d')+1]);
  for (const name of names) assert.match(name, /^restore_[a-f0-9]{32}$/);
  assert.notEqual(...names);
  for (const idx of [2,5]) assert.ok(calls[idx].includes('--single-transaction'));
});

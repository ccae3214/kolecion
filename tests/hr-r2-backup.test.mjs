import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { resolveR2Config, uploadBackupToR2, uploadBufferToR2 } from '../scripts/r2-backup.mjs';

const required = {
  CLOUDFLARE_R2_ACCOUNT_ID: 'account',
  CLOUDFLARE_R2_BUCKET: 'private-bucket',
  CLOUDFLARE_R2_ACCESS_KEY_ID: 'access-key',
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'secret-key',
};

test('R2 configuration is optional, but partial configuration names missing keys', () => {
  assert.equal(resolveR2Config({}, {}), null);
  assert.throws(() => resolveR2Config({ CLOUDFLARE_R2_BUCKET: 'private-bucket' }, {}), /CLOUDFLARE_R2_ACCOUNT_ID/);
  assert.deepEqual(resolveR2Config({}, required), { ...required, prefix: 'backups' });
});

test('R2 upload uses unique conditional keys and verifies size and SHA-256 metadata', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'r2-backup-'));
  const file = path.join(dir, 'kolecion_db.dump');
  await writeFile(file, 'verified backup bytes');
  const sent = [];
  const client = {
    async send(command) {
      sent.push(command);
      if (command instanceof PutObjectCommand) return {};
      if (command instanceof GetObjectCommand) {
        return {
          Body: Readable.from(['verified backup bytes']),
          Metadata: sent[0].input.Metadata,
        };
      }
      throw new Error('unexpected command');
    },
  };
  try {
    const first = await uploadBackupToR2({
      file, database: 'kolecion_db', config: { ...required, prefix: 'daily' }, client,
      now: new Date('2026-12-09T19:00:00.000Z'), id: 'one',
    });
    const second = await uploadBackupToR2({
      file, database: 'kolecion_db', config: { ...required, prefix: 'daily' }, client,
      now: new Date('2026-12-09T19:00:00.000Z'), id: 'two',
    });
    assert.notEqual(first.key, second.key);
    assert.equal(first.key, 'daily/kolecion_db/20261209T190000Z-one.dump');
    assert.equal(sent[0].input.IfNoneMatch, '*');
    assert.equal(first.size, Buffer.byteLength('verified backup bytes'));
    assert.match(first.sha256, /^[a-f0-9]{64}$/);
    assert.equal(sent.filter(command => command instanceof GetObjectCommand).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('R2 upload rejects a remote object whose size or checksum differs', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'r2-backup-'));
  const file = path.join(dir, 'backup.dump');
  await writeFile(file, 'content');
  const client = {
    async send(command) {
      return command instanceof PutObjectCommand
        ? {}
        : { Body: Readable.from(['different']), Metadata: { sha256: 'wrong' } };
    },
  };
  try {
    await assert.rejects(
      uploadBackupToR2({ file, database: 'kolecion_db', config: { ...required, prefix: 'backups' }, client, id: 'test' }),
      /R2 backup upload or verification failed/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('R2 buffer upload stores encrypted environment bytes under a unique verified key', async () => {
  const body = Buffer.from('encrypted environment bytes');
  const sent = [];
  const client = {
    async send(command) {
      sent.push(command);
      return command instanceof PutObjectCommand
        ? {}
        : { Body: Readable.from([body]), Metadata: sent[0].input.Metadata };
    },
  };
  const result = await uploadBufferToR2({
    buffer: body,
    folder: 'environment',
    extension: 'env.enc',
    config: { ...required, prefix: 'daily' },
    client,
    now: new Date('2026-12-09T19:00:00.000Z'),
    id: 'one',
  });
  assert.equal(result.key, 'daily/environment/20261209T190000Z-one.env.enc');
  assert.equal(sent[0].input.Body, body);
  assert.equal(sent[0].input.IfNoneMatch, '*');
  assert.equal(result.size, body.length);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
});

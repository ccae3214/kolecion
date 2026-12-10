import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptPhoto } from '../src/lib/hr-worker-photo.js';
import { parseDocumentKey, canDecrypt, checkTable, formatReport, ENCRYPTED_TABLES } from '../scripts/check-document-key.mjs';

const key = randomBytes(32);
const rowFor = (k, id) => { const e = encryptPhoto(k, randomBytes(100)); return { id, iv: e.iv, auth_tag: e.authTag, encrypted_data: e.encrypted, sha256: e.sha256 }; };

test('parseDocumentKey only accepts 32-byte base64', () => {
  assert.equal(parseDocumentKey(key.toString('base64')).length, 32);
  assert.equal(parseDocumentKey(randomBytes(16).toString('base64')), null);
  assert.equal(parseDocumentKey(''), null);
  assert.equal(parseDocumentKey('not base64!'), null);
});

test('canDecrypt tells the right key from a wrong one', () => {
  const row = rowFor(key, 1);
  assert.equal(canDecrypt(key, row), true);
  assert.equal(canDecrypt(randomBytes(32), row), false);
});

test('checkTable counts failures and reports missing tables', async () => {
  const rows = [rowFor(key, 1), rowFor(randomBytes(32), 2)];
  const db = { query: async sql => (sql.includes('to_regclass') ? { rows: [{ name: 'x' }] } : { rows }) };
  const result = await checkTable(db, key, ENCRYPTED_TABLES[0]);
  assert.deepEqual([result.total, result.ok, result.failedIds], [2, 1, ['2']]);
  const none = await checkTable({ query: async () => ({ rows: [{ name: null }] }) }, key, ENCRYPTED_TABLES[1]);
  assert.equal(none.missing, true);
  const report = formatReport([result, none]);
  assert.equal(report.failed, 1);
  assert.match(report.text, /Recover the old HR_DOCUMENT_ENCRYPTION_KEY/);
});

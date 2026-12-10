import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { decryptEnvBackup, encryptEnvBackup } from '../scripts/env-backup-crypto.mjs';

test('encrypted environment backup hides plaintext and round-trips with the matching RSA private key', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const plaintext = Buffer.from('CLOUDFLARE_R2_SECRET_ACCESS_KEY=secret-value\n');
  const encrypted = encryptEnvBackup(plaintext, publicKey);
  assert.equal(encrypted.toString('utf8').includes('secret-value'), false);
  assert.deepEqual(decryptEnvBackup(encrypted, privateKey), plaintext);
});

test('encrypted environment backup rejects a different RSA private key', () => {
  const first = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const second = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const encrypted = encryptEnvBackup(Buffer.from('sensitive'), first.publicKey);
  assert.throws(() => decryptEnvBackup(encrypted, second.privateKey));
});

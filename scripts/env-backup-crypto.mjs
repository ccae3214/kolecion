import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FORMAT = 'kolecion-env-backup-v1';

export function encryptEnvBackup(contents, publicKeyPem) {
  const publicKey = createPublicKey(publicKeyPem);
  if (publicKey.asymmetricKeyType !== 'rsa') throw new Error('The environment backup public key must be RSA.');

  const dataKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey, iv);
  const ciphertext = Buffer.concat([cipher.update(contents), cipher.final()]);
  const wrappedKey = publicEncrypt({
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
  }, dataKey);

  return Buffer.from(`${JSON.stringify({
    format: FORMAT,
    wrappedKey: wrappedKey.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  })}\n`);
}

export function decryptEnvBackup(encrypted, privateKeyPem) {
  const envelope = JSON.parse(Buffer.isBuffer(encrypted) ? encrypted.toString('utf8') : encrypted);
  if (envelope.format !== FORMAT || !envelope.wrappedKey || !envelope.iv || !envelope.authTag || typeof envelope.ciphertext !== 'string') {
    throw new Error('Unsupported or invalid encrypted environment backup.');
  }

  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== 'rsa') throw new Error('The environment backup private key must be RSA.');
  const dataKey = privateDecrypt({
    key: privateKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
  }, Buffer.from(envelope.wrappedKey, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', dataKey, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
}

async function restoreFromBackup(argv) {
  let encryptedPath = '';
  let privateKeyPath = '';
  let outputPath = '';
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--decrypt') encryptedPath = argv[++index] || '';
    else if (argv[index] === '--private-key') privateKeyPath = argv[++index] || '';
    else if (argv[index] === '--out') outputPath = argv[++index] || '';
    else throw new Error(`Unknown argument: ${argv[index]}`);
  }
  if (!encryptedPath || !privateKeyPath || !outputPath) {
    throw new Error('Usage: node scripts/env-backup-crypto.mjs --decrypt <backup.env.enc> --private-key <private.pem> --out <restored.env>');
  }

  const plaintext = decryptEnvBackup(await readFile(encryptedPath), await readFile(privateKeyPath));
  const destination = path.resolve(outputPath);
  await writeFile(destination, plaintext, { flag: 'wx', mode: 0o600 });
  console.log(`Decrypted environment written to ${destination}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  restoreFromBackup(process.argv.slice(2)).catch(error => {
    console.error(`Environment backup restore failed: ${error.message}`);
    process.exit(1);
  });
}

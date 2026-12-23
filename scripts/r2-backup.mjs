import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

const REQUIRED_R2_KEYS = [
  'CLOUDFLARE_R2_ACCOUNT_ID',
  'CLOUDFLARE_R2_BUCKET',
  'CLOUDFLARE_R2_ACCESS_KEY_ID',
  'CLOUDFLARE_R2_SECRET_ACCESS_KEY',
];

function createR2Client(config) {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${config.CLOUDFLARE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.CLOUDFLARE_R2_ACCESS_KEY_ID,
      secretAccessKey: config.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    },
  });
}

async function uploadAndVerify({ body, key, size, digest, config, client, failureMessage }) {
  const ownsClient = !client;
  const s3 = client || createR2Client(config);
  try {
    await s3.send(new PutObjectCommand({
      Bucket: config.CLOUDFLARE_R2_BUCKET,
      Key: key,
      Body: body,
      ContentLength: size,
      ContentType: 'application/octet-stream',
      IfNoneMatch: '*',
      Metadata: { sha256: digest },
    }));

    const verified = await s3.send(new GetObjectCommand({
      Bucket: config.CLOUDFLARE_R2_BUCKET,
      Key: key,
    }));
    const remoteHash = createHash('sha256');
    let remoteSize = 0;
    for await (const chunk of verified.Body) {
      remoteHash.update(chunk);
      remoteSize += chunk.length;
    }
    if (remoteSize !== size || remoteHash.digest('hex') !== digest || verified.Metadata?.sha256 !== digest) {
      throw new Error('Remote object verification did not match the uploaded backup.');
    }
    return { key, size, sha256: digest };
  } catch {
    throw new Error(failureMessage);
  } finally {
    if (ownsClient) s3.destroy();
  }
}

export function resolveR2Config(env = {}, envFile = {}) {
  const config = Object.fromEntries(REQUIRED_R2_KEYS.map(key => [key, env[key] || envFile[key] || '']));
  const configured = Object.values(config).some(Boolean);
  if (!configured) return null;

  const missing = REQUIRED_R2_KEYS.filter(key => !config[key]);
  if (missing.length) throw new Error(`R2 backup configuration is incomplete. Set: ${missing.join(', ')}.`);

  const prefix = env.CLOUDFLARE_R2_PREFIX || envFile.CLOUDFLARE_R2_PREFIX || 'backups';
  if (prefix.startsWith('/') || prefix.split('/').includes('..')) {
    throw new Error('CLOUDFLARE_R2_PREFIX must be a relative object-key prefix.');
  }

  return { ...config, prefix: prefix.replace(/\/+$/, '') };
}

async function sha256File(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function uploadBackupToR2({ file, database, config, client, now = new Date(), id = randomUUID() }) {
  return uploadFileToR2({ file, folder: database, extension: 'dump', config, client, now, id });
}

// 通用檔案上傳（盲點 12-2：記帳 SQLite 快照也走同一條驗證路徑）。
export async function uploadFileToR2({ file, folder, extension, config, client, now = new Date(), id = randomUUID() }) {
  if (!/^[a-z][a-z0-9_-]*$/.test(folder)) throw new Error('R2 object folder is invalid.');
  if (!/^[a-z0-9]+(?:\.[a-z0-9]+)*$/.test(extension)) throw new Error('R2 object extension is invalid.');
  const digest = await sha256File(file);
  const { size } = await stat(file);
  const timestamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const key = `${config.prefix}/${folder}/${timestamp}-${id}.${extension}`;
  return uploadAndVerify({
    body: createReadStream(file),
    key,
    size,
    digest,
    config,
    client,
    failureMessage: 'R2 backup upload or verification failed. Check bucket access, network, and R2 configuration.',
  });
}

export async function uploadBufferToR2({ buffer, folder, extension, config, client, now = new Date(), id = randomUUID() }) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('R2 upload body must be a Buffer.');
  if (!/^[a-z][a-z0-9_-]*$/.test(folder)) throw new Error('R2 object folder is invalid.');
  if (!/^[a-z0-9]+(?:\.[a-z0-9]+)*$/.test(extension)) throw new Error('R2 object extension is invalid.');

  const timestamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const key = `${config.prefix}/${folder}/${timestamp}-${id}.${extension}`;
  const digest = createHash('sha256').update(buffer).digest('hex');
  return uploadAndVerify({
    body: buffer,
    key,
    size: buffer.length,
    digest,
    config,
    client,
    failureMessage: 'R2 environment backup upload or verification failed. Check bucket access, network, and R2 configuration.',
  });
}

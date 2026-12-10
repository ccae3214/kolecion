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
  const ownsClient = !client;
  const s3 = client || new S3Client({
    region: 'auto',
    endpoint: `https://${config.CLOUDFLARE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.CLOUDFLARE_R2_ACCESS_KEY_ID,
      secretAccessKey: config.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    },
  });

  const digest = await sha256File(file);
  const { size } = await stat(file);
  const timestamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const key = `${config.prefix}/${database}/${timestamp}-${id}.dump`;

  try {
    await s3.send(new PutObjectCommand({
      Bucket: config.CLOUDFLARE_R2_BUCKET,
      Key: key,
      Body: createReadStream(file),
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
    throw new Error('R2 backup upload or verification failed. Check bucket access, network, and R2 configuration.');
  } finally {
    if (ownsClient) s3.destroy();
  }
}

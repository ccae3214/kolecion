// 上傳檔案的加密儲存共用件：文件上傳與聊天附件共用同一把 HR_DOCUMENT_ENCRYPTION_KEY、
// 同一套 magic bytes 驗證與 AES-256-GCM 加密，避免兩邊口徑漂移。
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 與文件上傳相同上限

export function documentKey(env = process.env) {
  const key = Buffer.from(env.HR_DOCUMENT_ENCRYPTION_KEY || '', 'base64');
  return key.length === 32 ? key : null;
}

// 只認 magic bytes，不信任副檔名／瀏覽器給的 content type。
export function detectContentType(data) {
  if (!Buffer.isBuffer(data) || !data.length) return null;
  if (data.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  return null;
}

export function encryptFile(plain, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return {
    iv, authTag: cipher.getAuthTag(), encrypted,
    sha256: createHash('sha256').update(plain).digest('hex'),
  };
}

export function decryptFile({ iv, authTag, encrypted }, key) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

// 檔名清洗：去掉路徑與控制字元，保留可讀名稱；下載時再做 RFC 5987 編碼。
export function cleanFilename(name, fallback = '文件') {
  const raw = String(name || '').trim().slice(0, 180).replace(/[\\/\u0000-\u001f]/g, '_');
  return raw || fallback;
}

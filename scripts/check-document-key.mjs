#!/usr/bin/env node
// 檢查 HR_DOCUMENT_ENCRYPTION_KEY 能不能解開資料庫裡已加密的文件與照片（只讀，不會修改任何資料）。
// Checks whether HR_DOCUMENT_ENCRYPTION_KEY can decrypt the encrypted documents and photos already in the database (read-only).
//
//   docker compose exec app node scripts/check-document-key.mjs
//
// 換新環境、還原備份後用：全部「可解密」代表金鑰正確；「無法解密」代表這些檔案是用另一把（舊的）金鑰加密的。
// Use after moving to a new environment or restoring a backup.
import { createDecipheriv, createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const ENCRYPTED_TABLES = [
  { table: 'hr_document_files', id: 'submission_id', zh: '工作者文件', en: 'Worker documents' },
  { table: 'hr_employer_documents', id: 'id', zh: '雇主文件', en: 'Employer documents' },
  { table: 'hr_agency_certificates', id: 'id', zh: '仲介證書', en: 'Agency certificates' },
  { table: 'hr_worker_photos', id: 'worker_id', zh: '履歷照片', en: 'Resume photos' },
];

// 回傳 32 bytes 金鑰；格式不對回傳 null。
export function parseDocumentKey(value) {
  const text = String(value || '').trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const key = Buffer.from(text, 'base64');
  return key.length === 32 ? key : null;
}

// 這一筆能不能用 key 解開並通過 SHA-256 驗證。
export function canDecrypt(key, row) {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, row.iv);
    decipher.setAuthTag(row.auth_tag);
    const data = Buffer.concat([decipher.update(row.encrypted_data), decipher.final()]);
    const actual = createHash('sha256').update(data).digest();
    const stored = Buffer.from(String(row.sha256 || ''), 'hex');
    return actual.length === stored.length && timingSafeEqual(actual, stored);
  } catch {
    return false;
  }
}

export async function checkTable(db, key, spec) {
  const exists = await db.query('SELECT to_regclass($1) AS name', [`public.${spec.table}`]);
  if (!exists.rows[0]?.name) return { ...spec, missing: true, total: 0, ok: 0, failedIds: [] };
  const { rows } = await db.query(`SELECT ${spec.id} AS id, iv, auth_tag, encrypted_data, sha256 FROM ${spec.table} ORDER BY 1`);
  const failedIds = rows.filter(row => !canDecrypt(key, row)).map(row => String(row.id));
  return { ...spec, missing: false, total: rows.length, ok: rows.length - failedIds.length, failedIds };
}

export function formatReport(results) {
  const lines = [];
  for (const r of results) {
    if (r.missing) { lines.push(`- ${r.zh} / ${r.en}: 資料表尚未建立 / table not created yet`); continue; }
    lines.push(`- ${r.zh} / ${r.en}: 共 ${r.total} 筆，可解密 ${r.ok}，無法解密 ${r.failedIds.length} / ${r.total} total, ${r.ok} OK, ${r.failedIds.length} failed`);
    if (r.failedIds.length) lines.push(`  無法解密的編號 / failed ids (${r.id}): ${r.failedIds.slice(0, 20).join(', ')}${r.failedIds.length > 20 ? ' …' : ''}`);
  }
  const total = results.reduce((sum, r) => sum + r.total, 0);
  const failed = results.reduce((sum, r) => sum + r.failedIds.length, 0);
  if (!total) lines.push('資料庫裡還沒有加密檔案，這把金鑰可以直接使用。 / No encrypted files yet; this key is ready to use.');
  else if (!failed) lines.push('全部可以解密，金鑰正確。 / Everything decrypts; the key is correct.');
  else lines.push('有檔案無法解密：它們是用另一把金鑰加密的。請找回舊的 HR_DOCUMENT_ENCRYPTION_KEY；找不回來，這些檔案只能請使用者重新上傳。 / Some files were encrypted with a different key. Recover the old HR_DOCUMENT_ENCRYPTION_KEY; otherwise these files must be uploaded again.');
  return { text: lines.join('\n'), total, failed };
}

async function main() {
  const key = parseDocumentKey(process.env.HR_DOCUMENT_ENCRYPTION_KEY);
  if (!key) {
    console.error('HR_DOCUMENT_ENCRYPTION_KEY 沒有設定或不是 32 bytes Base64。 / HR_DOCUMENT_ENCRYPTION_KEY is missing or not 32 bytes of Base64.');
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL 沒有設定，請在 app 容器裡執行。 / DATABASE_URL is not set; run this inside the app container.');
    process.exit(2);
  }
  const { default: pg } = await import('pg');
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: false, max: 1 });
  try {
    const results = [];
    for (const spec of ENCRYPTED_TABLES) results.push(await checkTable(db, key, spec));
    const report = formatReport(results);
    console.log(report.text);
    process.exitCode = report.failed ? 1 : 0;
  } finally {
    await db.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => { console.error('檢查失敗 / Check failed:', error.message); process.exit(2); });
}

// 工作者履歷 PDF 的下載檔名：履歷編號 + 兩個連字號 + 姓-名-中間名，例如 CTF-26001--surname-firstname-midname.pdf。
// 純函式模組（不含 'use client'），瀏覽器端下載與測試共用。
import { splitPersonName } from '@/lib/person-name';

// 檔名只留各國文字、數字與 . _ -；空白一律改成 -，其餘符號直接丟掉，避免下載時被系統改名。
function fileSafe(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\p{M}._-]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
}

export function workerResumeFileName(worker, fallbackLabel = 'worker-resume') {
  const profile = worker?.resume_profile && typeof worker.resume_profile === 'object' ? worker.resume_profile : {};
  const code = fileSafe(profile.referenceNo);
  const { surname, givenName, middleName } = splitPersonName(worker?.name);
  const name = [surname, givenName, middleName].map(fileSafe).filter(Boolean).join('-');
  const base = code && name ? `${code}--${name}` : (code || name || `${fallbackLabel}-${worker?.id || 'profile'}`);
  return `${base}.pdf`;
}

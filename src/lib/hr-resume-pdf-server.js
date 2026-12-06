// 伺服器端：呼叫 Rust 解析器（rust/resume-pdf）讀取履歷 PDF，回傳文字與照片。
// 解析器是獨立執行檔（Docker 內在 /usr/local/bin/resume-pdf），用子行程呼叫，
// 壞掉的 PDF 最多讓子行程結束，不會拖垮 Next.js。
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const RESUME_PDF_MAX_BYTES = 15 * 1024 * 1024;
const PARSE_TIMEOUT_MS = 150_000;
const MAX_CONCURRENT = 2;
const MAX_TEXT_CHARS = 400_000;
const MAX_PHOTO_CHARS = 2_100_000;
// 解析器會回報的錯誤代碼；前端依語言對應成訊息。
export const RESUME_PDF_ERROR_CODES = new Set(['invalid_pdf', 'encrypted', 'too_many_pages', 'no_text', 'ocr_unavailable', 'parser_unavailable', 'busy', 'timeout', 'too_large']);

let running = 0;

export function resumePdfBinaryPath(env = process.env, exists = existsSync) {
  const name = process.platform === 'win32' ? 'resume-pdf.exe' : 'resume-pdf';
  const candidates = [
    env.RESUME_PDF_BIN,
    path.join(process.cwd(), 'bin', name),
    path.join('/usr/local/bin', name),
    path.join(process.cwd(), 'rust', 'resume-pdf', 'target', 'release', name),
  ].filter(Boolean);
  return candidates.find(candidate => exists(candidate)) || '';
}

// 整理解析器輸出：只留下我們認得的欄位，並限制大小與格式。
export function normalizeParserOutput(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, code: 'invalid_pdf', pages: 0 };
  const photo = typeof raw.photoDataUrl === 'string' && raw.photoDataUrl.length <= MAX_PHOTO_CHARS && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(raw.photoDataUrl) ? raw.photoDataUrl : '';
  const pages = Number.isInteger(raw.pages) && raw.pages >= 0 ? raw.pages : 0;
  if (!raw.ok) return { ok: false, code: RESUME_PDF_ERROR_CODES.has(raw.code) ? raw.code : 'invalid_pdf', pages, photoDataUrl: photo };
  const text = typeof raw.text === 'string' ? raw.text.slice(0, MAX_TEXT_CHARS) : '';
  if (!text.trim()) return { ok: false, code: 'no_text', pages, photoDataUrl: photo };
  const textSource = ['text-layer', 'ocr', 'mixed'].includes(raw.textSource) ? raw.textSource : 'text-layer';
  return { ok: true, pages, text, textSource, ocrPages: Number.isInteger(raw.ocrPages) ? raw.ocrPages : 0, photoDataUrl: photo };
}

function runBinary(binary, file) {
  return new Promise((resolve, reject) => {
    execFile(binary, [file], { timeout: PARSE_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true, env: process.env }, (error, stdout) => {
      if (error) { reject(error.killed || error.signal === 'SIGTERM' ? Object.assign(new Error('timeout'), { code: 'timeout' }) : error); return; }
      try { resolve(JSON.parse(String(stdout))); } catch { reject(Object.assign(new Error('bad output'), { code: 'invalid_pdf' })); }
    });
  });
}

// buffer：已確認是 PDF 的檔案內容。回傳 normalizeParserOutput 的結果；無法執行時回傳 { ok:false, code }。
export async function parseResumePdfBuffer(buffer, { binary = resumePdfBinaryPath() } = {}) {
  if (!binary) return { ok: false, code: 'parser_unavailable', pages: 0 };
  if (buffer.length > RESUME_PDF_MAX_BYTES) return { ok: false, code: 'too_large', pages: 0 };
  if (running >= MAX_CONCURRENT) return { ok: false, code: 'busy', pages: 0 };
  running += 1;
  let dir = '';
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 'resume-pdf-'));
    const file = path.join(dir, 'upload.pdf');
    await writeFile(file, buffer, { mode: 0o600 });
    return normalizeParserOutput(await runBinary(binary, file));
  } catch (error) {
    if (error?.code === 'timeout') return { ok: false, code: 'timeout', pages: 0 };
    if (error?.code === 'invalid_pdf') return { ok: false, code: 'invalid_pdf', pages: 0 };
    console.error('hr_resume_pdf_parse_failed', error?.code || error?.name || 'Error');
    return { ok: false, code: 'parser_unavailable', pages: 0 };
  } finally {
    running -= 1;
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

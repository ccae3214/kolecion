// 伺服器端：把上傳的個人文件（圖片或 PDF）轉成文字，給預檢規則（hr-document-precheck.js）判讀。
// 全部在本機執行：圖片用 sharp 前處理後交給 tesseract；PDF 交給既有的 Rust 解析器（文字層，沒有就 OCR）。
// 文件內容不會送到任何外部服務。
//
// 用既有 212 份文件校準過的做法（2026-12）：
// - 一般文件：灰階、長邊縮放到 1600～2400、拉對比，tesseract --psm 3。
// - 讀出的字太少（NBI 常見：A4 掃描裡只有一小張，字太小）→ 放大 2 倍再讀一次，最後才試其他方向。
// - 護照：另外裁下底部 40%（MRZ 所在），四個方向各試，限定 MRZ 字元，讀到檢查碼正確就停。簽證（貼紙底部也有 MRZ）同樣處理。
// - 字夠多但讀不到這類文件自己的表頭（例如照片上下顛倒，讀出一堆亂碼）→ 再試其他方向，讀到表頭就停。
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { findMrz } from './hr-document-mrz.js';
import { MIN_TEXT_CHARS, matchesOwnType, textChars } from './hr-document-precheck.js';

const TESSERACT_TIMEOUT_MS = 120_000;
const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';
const MAX_ENLARGED_EDGE = 6000;
const MAX_TEXT_CHARS = 200_000;

export const PASSPORT_TYPES = new Set(['passport_new', 'passport_old']);
const MRZ_TYPES = new Set([...PASSPORT_TYPES, 'visa']);

// 預設：本機 tesseract，從 stdin 讀圖、輸出到 stdout。找不到執行檔時丟出 code=ocr_unavailable。
export function runTesseract(png, args, { bin = process.env.HR_OCR_TESSERACT_BIN || 'tesseract', timeoutMs = TESSERACT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, ['stdin', 'stdout', ...args], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (error) {
      reject(Object.assign(new Error('ocr unavailable'), { code: 'ocr_unavailable', cause: error }));
      return;
    }
    const out = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', chunk => out.push(chunk));
    child.on('error', error => {
      clearTimeout(timer);
      reject(Object.assign(new Error('ocr unavailable'), { code: error.code === 'ENOENT' ? 'ocr_unavailable' : 'ocr_failed', cause: error }));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) { reject(Object.assign(new Error('ocr timeout'), { code: 'timeout' })); return; }
      resolve(Buffer.concat(out).toString('utf8'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(png);
  });
}

// 灰階＋拉對比；長邊限制在 [minEdge, maxEdge]（會放大太小的圖）
async function prepare(buffer, { rotate = 0, scale = 1, minEdge = 1600, maxEdge = 2400, bottom = 0 } = {}) {
  let image = sharp(buffer, { failOn: 'none', limitInputPixels: 80_000_000 }).rotate(); // 依 EXIF 轉正
  if (rotate) image = sharp(await image.toBuffer()).rotate(rotate);
  let { data, info } = await image.grayscale().raw().toBuffer({ resolveWithObject: true });
  let width = info.width; let height = info.height;
  let pipeline = sharp(data, { raw: { width, height, channels: info.channels } });
  if (bottom) {
    const top = Math.floor(height * (1 - bottom));
    pipeline = pipeline.extract({ left: 0, top, width, height: height - top });
    height -= top;
  }
  const longEdge = Math.max(width, height);
  let target = longEdge * scale;
  if (scale === 1) target = Math.min(Math.max(longEdge, minEdge), maxEdge);
  target = Math.min(Math.round(target), MAX_ENLARGED_EDGE);
  if (target !== longEdge) pipeline = pipeline.resize(width >= height ? { width: target } : { height: target });
  return pipeline.normalize().png({ compressionLevel: 1 }).toBuffer();
}

const mrzKind = typeKey => (typeKey === 'visa' ? { kind: 'V' } : {});

async function ocrMrz(buffer, tesseract, typeKey) {
  let fallback = null;
  for (const rotate of [0, 180, 90, 270]) {
    const png = await prepare(buffer, { rotate, bottom: 0.4, minEdge: 1800, maxEdge: 2400 });
    for (const psm of ['6', '11']) {
      const text = await tesseract(png, ['-l', 'eng', '--psm', psm, '-c', `tessedit_char_whitelist=${MRZ_WHITELIST}`]);
      const mrz = findMrz(text, mrzKind(typeKey));
      if (mrz?.valid) return text;
      if (mrz?.expiryDateValid && !fallback) fallback = text;
    }
  }
  return fallback || '';
}

async function ocrImage(buffer, { typeKey, tesseract }) {
  const read = png => tesseract(png, ['-l', 'eng', '--psm', '3']);
  let text = await read(await prepare(buffer));
  let passes = 1;
  if (textChars(text) < MIN_TEXT_CHARS) {
    const enlarged = await read(await prepare(buffer, { scale: 2 }));
    passes += 1;
    if (textChars(enlarged) > textChars(text)) text = enlarged;
  }
  if (textChars(text) < MIN_TEXT_CHARS) {
    for (const rotate of [90, 270, 180]) {
      const rotated = await read(await prepare(buffer, { rotate }));
      passes += 1;
      if (textChars(rotated) > textChars(text)) text = rotated;
      if (textChars(text) >= MIN_TEXT_CHARS) break;
    }
  } else if (matchesOwnType(typeKey, text) === false && !MRZ_TYPES.has(typeKey)) {
    // 字很多卻沒有表頭：可能是倒置或橫放的照片。換方向讀到表頭才採用，否則保留原本的結果
    for (const rotate of [180, 90, 270]) {
      const rotated = await read(await prepare(buffer, { rotate }));
      passes += 1;
      if (matchesOwnType(typeKey, rotated)) { text = rotated; break; }
    }
  }
  // 護照、簽證：主文字裡就讀得到有效 MRZ 時不必再跑 MRZ 專用流程
  let mrzText = '';
  if (MRZ_TYPES.has(typeKey) && !findMrz(text, mrzKind(typeKey))?.valid) mrzText = await ocrMrz(buffer, tesseract, typeKey);
  return { text, mrzText, passes };
}

// 回傳 { ok:true, text, mrzText, source:'image'|'pdf-text'|'pdf-ocr', ms } 或 { ok:false, code }。
// tesseract / parsePdf 可注入（測試與評估用）。
export async function ocrDocument(buffer, contentType, { typeKey = '', tesseract = runTesseract, parsePdf } = {}) {
  const started = Date.now();
  try {
    if (contentType === 'application/pdf') {
      const parse = parsePdf || (await import('./hr-resume-pdf-server.js')).parseResumePdfBuffer;
      const result = await parse(buffer);
      if (!result.ok) return { ok: false, code: result.code || 'invalid_pdf', ms: Date.now() - started };
      return { ok: true, text: result.text.slice(0, MAX_TEXT_CHARS), mrzText: '', source: result.textSource === 'text-layer' ? 'pdf-text' : 'pdf-ocr', ms: Date.now() - started };
    }
    const { text, mrzText } = await ocrImage(buffer, { typeKey, tesseract });
    return { ok: true, text: text.slice(0, MAX_TEXT_CHARS), mrzText, source: 'image', ms: Date.now() - started };
  } catch (error) {
    const code = ['ocr_unavailable', 'timeout'].includes(error?.code) ? error.code : 'ocr_failed';
    return { ok: false, code, ms: Date.now() - started };
  }
}

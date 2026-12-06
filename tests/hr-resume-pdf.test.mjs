import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { normalizeParserOutput, parseResumePdfBuffer, resumePdfBinaryPath, RESUME_PDF_ERROR_CODES } from '../src/lib/hr-resume-pdf-server.js';
import { ResumeImportError, parseResumePdf, resumeImportDoneText, resumeImportErrorText } from '../src/lib/hr-resume-import.js';

const fixture = name => new URL(`./fixtures/resume-pdf/${name}`, import.meta.url);
const JPEG_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const hasCjk = text => /[㐀-鿿]/.test(text);

test('解析器輸出：只保留認得的欄位，照片必須是 JPEG data URL', () => {
  const ok = normalizeParserOutput({ ok: true, pages: 2, text: 'Name: A', textSource: 'ocr', ocrPages: 1, photoDataUrl: JPEG_URL, extra: 'x' });
  assert.deepEqual(ok, { ok: true, pages: 2, text: 'Name: A', textSource: 'ocr', ocrPages: 1, photoDataUrl: JPEG_URL });
  assert.equal(normalizeParserOutput({ ok: true, pages: 1, text: 'Name: A', photoDataUrl: 'data:image/svg+xml;base64,AAAA' }).photoDataUrl, '');
  assert.equal(normalizeParserOutput({ ok: true, pages: 1, text: 'Name: A', photoDataUrl: JPEG_URL + '<script>' }).photoDataUrl, '');
  assert.equal(normalizeParserOutput({ ok: true, pages: 1, text: 'Name: A', textSource: 'weird' }).textSource, 'text-layer');
});
test('解析器輸出：沒有文字視為 no_text，未知錯誤代碼視為 invalid_pdf', () => {
  assert.equal(normalizeParserOutput({ ok: true, pages: 1, text: '  \n ' }).code, 'no_text');
  assert.equal(normalizeParserOutput({ ok: false, code: 'rm -rf', pages: 1 }).code, 'invalid_pdf');
  assert.equal(normalizeParserOutput({ ok: false, code: 'encrypted' }).code, 'encrypted');
  assert.equal(normalizeParserOutput(null).code, 'invalid_pdf');
});
test('找解析器執行檔：RESUME_PDF_BIN 優先，找不到回傳空字串', () => {
  assert.equal(resumePdfBinaryPath({ RESUME_PDF_BIN: '/opt/custom' }, () => true), '/opt/custom');
  assert.equal(resumePdfBinaryPath({}, () => false), '');
});
test('沒有解析器時回報 parser_unavailable；檔案過大回報 too_large', async () => {
  assert.equal((await parseResumePdfBuffer(Buffer.from('%PDF-1.4'), { binary: '' })).code, 'parser_unavailable');
  assert.equal((await parseResumePdfBuffer(Buffer.alloc(15 * 1024 * 1024 + 1), { binary: '/bin/true' })).code, 'too_large');
});

test('每個錯誤代碼都有不同的中文與英文訊息，英文不含中文字', () => {
  const codes = [...RESUME_PDF_ERROR_CODES, 'not_pdf', 'network', 'auth', 'unknown'];
  const zh = new Set();
  for (const code of codes) {
    const error = new ResumeImportError(code);
    const zhText = resumeImportErrorText(error, 'zh'), enText = resumeImportErrorText(error, 'en');
    assert(hasCjk(zhText), `${code} zh`);
    assert(enText && !hasCjk(enText), `${code} en: ${enText}`);
    if (code !== 'invalid_pdf' && code !== 'unknown') assert(!zh.has(zhText), `${code} 訊息重複`);
    zh.add(zhText);
  }
});
test('成功提示有中英文；掃描檔會多一句請核對 OCR 結果', () => {
  for (const lang of ['zh', 'en']) {
    const plain = resumeImportDoneText({ importedPhoto: 'x', textSource: 'text-layer' }, lang);
    const ocr = resumeImportDoneText({ importedPhoto: '', textSource: 'ocr' }, lang);
    assert(ocr.length > plain.length);
    assert.equal(hasCjk(plain), lang === 'zh');
    assert.equal(hasCjk(ocr), lang === 'zh');
  }
});

function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve(run()).finally(() => { globalThis.fetch = original; });
}
const pdfFile = (name = 'resume.pdf', size = 100) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('前端：伺服器回傳文字後，欄位辨識結果與舊版一致', async () => {
  const text = 'Name: Maria Santos\nNationality: Filipino\nMobile: 0917\nPosition Applied: Domestic Helper\nDate of Birth: 1990-05-17\nSex: Female\nHeight: 160\nDo you smoke  Yes [ ]  No [x]';
  let sent;
  await withFetch(async (url, options) => { sent = { url, method: options.method, hasFile: options.body.get('file') instanceof File }; return jsonResponse(200, { ok: true, text, photoDataUrl: JPEG_URL, textSource: 'text-layer', pages: 1 }); }, async () => {
    const result = await parseResumePdf(pdfFile());
    assert.deepEqual(sent, { url: '/api/hr/resume-import', method: 'POST', hasFile: true });
    assert.equal(result.topLevel.name, 'Maria Santos');
    assert.equal(result.topLevel.jobPreference, '家庭幫傭');
    assert.equal(result.parsed.gender, 'female');
    assert.equal(result.parsed.height, '160');
    assert.equal(result.parsed.birthDate, '1990-05-17');
    assert.equal(result.parsed.smokes, '否');
    assert.equal(result.parsed.photoDataUrl, JPEG_URL);
    assert.equal(result.importedPhoto, JPEG_URL);
    assert.equal(result.textSource, 'text-layer');
  });
});
test('前端：伺服器錯誤代碼、未登入、斷線都轉成 ResumeImportError', async () => {
  const cases = [
    [() => jsonResponse(422, { ok: false, code: 'encrypted' }), 'encrypted'],
    [() => jsonResponse(422, { ok: false, code: 'ocr_unavailable' }), 'ocr_unavailable'],
    [() => jsonResponse(401, { error: 'Authentication required' }), 'auth'],
    [() => jsonResponse(403, { error: 'HR membership required' }), 'auth'],
    [() => new Response('<html>502</html>', { status: 502 }), 'invalid_pdf'],
  ];
  for (const [respond, code] of cases) {
    await withFetch(async () => respond(), async () => { await assert.rejects(parseResumePdf(pdfFile()), error => error instanceof ResumeImportError && error.code === code, code); });
  }
  await withFetch(async () => { throw new TypeError('fetch failed'); }, async () => { await assert.rejects(parseResumePdf(pdfFile()), { code: 'network' }); });
});
test('前端：非 PDF、超過 15 MB 在送出前就擋下，不會呼叫伺服器', async () => {
  let called = false;
  await withFetch(async () => { called = true; return jsonResponse(200, {}); }, async () => {
    await assert.rejects(parseResumePdf(new File(['x'], 'a.png', { type: 'image/png' })), { code: 'not_pdf' });
    await assert.rejects(parseResumePdf(pdfFile('big.pdf', 15 * 1024 * 1024 + 1)), { code: 'too_large' });
    await assert.rejects(parseResumePdf(null), { code: 'not_pdf' });
  });
  assert.equal(called, false);
});

test('專案不再使用 pdfjs-dist，呼叫端都走中英文訊息函式', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['pdfjs-dist'], undefined);
  for (const file of ['src/lib/hr-resume-import.js', 'src/components/HrManagement.jsx', 'src/components/HrMemberPortal.jsx']) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert(!/pdfjs/i.test(source), `${file} 還有 pdfjs`);
  }
  for (const file of ['src/components/HrManagement.jsx', 'src/components/HrMemberPortal.jsx']) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert(source.includes('resumeImportErrorText(') && source.includes('resumeImportDoneText('), file);
  }
});
test('提示文字的英文翻譯（字典）跟畫面上的中文一致', async () => {
  const dictionary = await readFile(new URL('../src/lib/hr-translations.jsx', import.meta.url), 'utf8');
  for (const file of ['src/components/HrManagement.jsx', 'src/components/HrMemberPortal.jsx']) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    const hint = source.match(/讀取到的欄位會先填入[^<]*檔案上限 15 MB。/)?.[0];
    assert(hint, file);
    assert(dictionary.includes(`'${hint}':`), `${file} 的提示沒有英文翻譯`);
  }
});

// 以下用真的 Rust 解析器跑 PDF；沒有編譯過解析器（也沒設 RESUME_PDF_BIN）時略過，CI 的 Rust 工作會完整測試。
const binary = resumePdfBinaryPath();
const skipReal = binary ? false : '找不到 resume-pdf 執行檔（cd rust/resume-pdf; cargo build --release）';
let ocrReady = false;
try { ocrReady = execFileSync('tesseract', ['--list-langs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).includes('eng'); } catch {}

test('Rust 解析器：文字 PDF 取出文字與照片', { skip: skipReal }, async () => {
  const result = await parseResumePdfBuffer(await readFile(fixture('resume-text.pdf')), { binary });
  assert.equal(result.ok, true);
  assert.equal(result.textSource, 'text-layer');
  assert.match(result.text, /Name: Maria Santos/);
  assert.match(result.photoDataUrl, /^data:image\/jpeg;base64,/);
});
test('Rust 解析器：低解析度內嵌照片走頁面裁切備援', { skip: skipReal }, async () => {
  const result = await parseResumePdfBuffer(await readFile(fixture('resume-smallphoto.pdf')), { binary });
  assert.equal(result.ok, true);
  assert.match(result.photoDataUrl, /^data:image\/jpeg;base64,/);
});
test('Rust 解析器：錯誤檔案回報對應代碼', { skip: skipReal }, async () => {
  for (const [name, code] of [['not-a-pdf.pdf', 'invalid_pdf'], ['encrypted.pdf', 'encrypted'], ['many-pages.pdf', 'too_many_pages']]) {
    assert.equal((await parseResumePdfBuffer(await readFile(fixture(name)), { binary })).code, code, name);
  }
});
test('Rust 解析器：掃描檔 PDF 用 OCR 讀出文字', { skip: skipReal || (ocrReady ? false : '沒有安裝 Tesseract（eng）') }, async () => {
  const result = await parseResumePdfBuffer(await readFile(fixture('resume-scan.pdf')), { binary });
  assert.equal(result.ok, true);
  assert.equal(result.textSource, 'ocr');
  assert.equal(result.ocrPages, 1);
  assert.match(result.text, /Maria Santos/);
  assert.match(result.text, /09171234567/);
});
test('Rust 解析器：沒有 Tesseract 時掃描檔回報 ocr_unavailable', { skip: skipReal }, async () => {
  process.env.RESUME_OCR_BIN = '/nonexistent/tesseract';
  try { assert.equal((await parseResumePdfBuffer(await readFile(fixture('resume-scan.pdf')), { binary })).code, 'ocr_unavailable'); }
  finally { delete process.env.RESUME_OCR_BIN; }
});

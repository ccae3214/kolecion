import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { ocrDocument } from '../src/lib/hr-document-ocr.js';
import { mrzCheckDigit } from '../src/lib/hr-document-mrz.js';

const image = (width = 800, height = 600) => sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
const LONG_TEXT = 'NATIONAL BUREAU OF INVESTIGATION CLEARANCE THIS IS TO CERTIFY THAT THE PERSON WHOSE NAME APPEARS HERE HAS NO RECORD';
const doc = 'P1234567A'; const birth = '900305'; const expiry = '310304';
const VALID_MRZ = `${'P<PHLDELA<CRUZ<<MARIA'.padEnd(44, '<')}\n${`${doc}${mrzCheckDigit(doc)}PHL${birth}${mrzCheckDigit(birth)}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<')}`;

// 假的 tesseract：記下每次呼叫的參數與圖片尺寸，依序回傳預先準備的文字
function fakeTesseract(replies) {
  const calls = [];
  const fn = async (png, args) => {
    const meta = await sharp(png).metadata();
    calls.push({ args, width: meta.width, height: meta.height });
    return typeof replies === 'function' ? replies(calls.length, args) : (replies[calls.length - 1] ?? '');
  };
  fn.calls = calls;
  return fn;
}

test('一般文件：第一次就讀到足夠的字，只跑一次 tesseract（psm 3，小圖放大到長邊 1600）', async () => {
  const tesseract = fakeTesseract([LONG_TEXT]);
  const result = await ocrDocument(await image(), 'image/jpeg', { typeKey: 'nbi_clearance', tesseract });
  assert.equal(result.ok, true);
  assert.equal(result.text, LONG_TEXT);
  assert.equal(tesseract.calls.length, 1);
  assert.deepEqual(tesseract.calls[0].args, ['-l', 'eng', '--psm', '3']);
  assert.equal(tesseract.calls[0].width, 1600);
});

test('字太少：放大 2 倍再讀；還是不夠才試其他方向', async () => {
  const tesseract = fakeTesseract(['', '', '', LONG_TEXT]);
  const result = await ocrDocument(await image(2400, 1800), 'image/jpeg', { typeKey: 'nbi_clearance', tesseract });
  assert.equal(result.text, LONG_TEXT);
  assert.equal(tesseract.calls[1].width, 4800, '第二次是放大 2 倍');
  assert.equal(tesseract.calls[2].width, 1800, '第三次轉 90 度（寬高對調）');
  assert.equal(tesseract.calls.length, 4);
});

test('護照：主文字沒有有效 MRZ 時，裁底部、限定 MRZ 字元再讀，讀到有效 MRZ 就停', async () => {
  const tesseract = fakeTesseract((n, args) => (n === 1 ? LONG_TEXT : args.includes('6') ? VALID_MRZ : ''));
  const result = await ocrDocument(await image(1600, 1200), 'image/jpeg', { typeKey: 'passport_new', tesseract });
  assert.equal(result.mrzText, VALID_MRZ);
  assert.equal(tesseract.calls.length, 2);
  assert.ok(tesseract.calls[1].args.some(arg => arg.startsWith('tessedit_char_whitelist=') && arg.endsWith('<')));
  assert.equal(tesseract.calls[1].height, Math.round(1800 * (480 / 1600)), '只取底部 40%，寬度縮放到 1800');
});

test('護照：主文字裡已有有效 MRZ 就不再跑 MRZ 專用流程', async () => {
  const tesseract = fakeTesseract([`${LONG_TEXT}\n${VALID_MRZ}`]);
  const result = await ocrDocument(await image(), 'image/jpeg', { typeKey: 'passport_old', tesseract });
  assert.equal(result.mrzText, '');
  assert.equal(tesseract.calls.length, 1);
});

test('PDF 交給解析器；tesseract 不存在時回報 ocr_unavailable', async () => {
  const pdf = await ocrDocument(Buffer.from('%PDF-1.4'), 'application/pdf', { parsePdf: async () => ({ ok: true, text: 'PEOS CERTIFICATE', textSource: 'text-layer' }) });
  assert.deepEqual({ ok: pdf.ok, text: pdf.text, source: pdf.source }, { ok: true, text: 'PEOS CERTIFICATE', source: 'pdf-text' });
  const busy = await ocrDocument(Buffer.from('%PDF-1.4'), 'application/pdf', { parsePdf: async () => ({ ok: false, code: 'busy' }) });
  assert.equal(busy.code, 'busy');
  const missing = await ocrDocument(await image(), 'image/jpeg', { tesseract: async () => { throw Object.assign(new Error('x'), { code: 'ocr_unavailable' }); } });
  assert.deepEqual({ ok: missing.ok, code: missing.code }, { ok: false, code: 'ocr_unavailable' });
});

test('字很多但沒有本類表頭（例如照片倒置）：換方向讀到表頭才採用', async () => {
  const garbage = 'SSO1 YBNoIy1 WY ¥S:££:80 9ZOT L0 190 U0 sem uiBo| 1se| INoA ubls wojrewBE|pououzUBIo) Y89£1Y-5660 MoUNd SS2IPpYV lew3 suiipue uoneuwoju 10e3uo0D';
  const upright = 'SOCIAL SECURITY SYSTEM MEMBER INFORMATION CONTRIBUTIONS HISTORY DELA CRUZ MARIA';
  const tesseract = fakeTesseract([garbage, upright]);
  const result = await ocrDocument(await image(1600, 1200), 'image/jpeg', { typeKey: 'sss_contribution', tesseract });
  assert.equal(result.text, upright);
  assert.equal(tesseract.calls.length, 2, '第二次（轉 180 度）就讀到表頭，不再試其他方向');
  const none = fakeTesseract([garbage, 'x', 'y', 'z']);
  const kept = await ocrDocument(await image(1600, 1200), 'image/jpeg', { typeKey: 'sss_contribution', tesseract: none });
  assert.equal(kept.text, garbage, '各方向都讀不到表頭時保留原本的結果');
  const noFingerprint = fakeTesseract([garbage]);
  await ocrDocument(await image(1600, 1200), 'image/jpeg', { typeKey: 'health_card', tesseract: noFingerprint });
  assert.equal(noFingerprint.calls.length, 1, '沒有表頭指紋的類型不多試');
});

test('簽證：主文字沒有 V 開頭的 MRZ 時，跑 MRZ 專用流程', async () => {
  const visa = `${'V<TWNDELA<CRUZ<<MARIA'.padEnd(44, '<')}\n${`${doc}${mrzCheckDigit(doc)}PHL${birth}${mrzCheckDigit(birth)}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<')}`;
  const tesseract = fakeTesseract((n, args) => (n === 1 ? `${LONG_TEXT}\n${VALID_MRZ}` : args.includes('6') ? visa : ''));
  const result = await ocrDocument(await image(1600, 1200), 'image/jpeg', { typeKey: 'visa', tesseract });
  assert.equal(result.mrzText, visa, '主文字裡只有護照 MRZ，不算簽證的');
});

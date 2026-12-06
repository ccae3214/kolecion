import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { ensureHrIdentitySchema, getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { RESUME_PDF_MAX_BYTES, parseResumePdfBuffer } from '@/lib/hr-resume-pdf-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

// 錯誤代碼對應的 HTTP 狀態；訊息文字由前端依中英文顯示（error 欄位只給 log 與舊版 client 用）。
const STATUS = { invalid_pdf: 415, encrypted: 422, too_many_pages: 422, no_text: 422, ocr_unavailable: 422, too_large: 413, busy: 429, timeout: 504, parser_unavailable: 503 };
const fail = (code, extra = {}) => NextResponse.json({ ok: false, code, error: code, ...extra }, { status: STATUS[code] || 400, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  await ensureHrIdentitySchema();
  const principal = await getHrPrincipal(session);
  if (!principal || !['admin', 'agency', 'worker'].includes(principal.role)) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });

  let form;
  try { form = await request.formData(); } catch { return fail('invalid_pdf'); }
  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') return fail('invalid_pdf');
  if (file.size <= 0) return fail('invalid_pdf');
  if (file.size > RESUME_PDF_MAX_BYTES) return fail('too_large');
  const buffer = Buffer.from(await file.arrayBuffer());
  // 只看檔頭，不信任副檔名或 Content-Type。
  if (!buffer.subarray(0, 1024).includes('%PDF-')) return fail('invalid_pdf');

  const result = await parseResumePdfBuffer(buffer);
  if (!result.ok) return fail(result.code, { pages: result.pages || 0, photoDataUrl: result.photoDataUrl || '' });
  return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
}

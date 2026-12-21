import { NextResponse } from 'next/server';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { requestPasswordReset } from '@/lib/hr-password-reset-store';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

// 忘記密碼申請。防帳號枚舉：不論 Email 是否有對應帳號、是否被頻率限制、
// 信有沒有寄成功，對外一律回同一份 { ok: true }（同狀態碼、同內容），
// 內部結果只進伺服器 log 的事件名，不含 Email／token。
export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  let body = {};
  try { body = await request.json(); } catch { /* 空內容也回同一份成功訊息 */ }
  // IP 只用於頻率限制計數（存雜湊）。nginx 會覆寫 X-Real-IP；若 app port 被直接連到，
  // 這個標頭可被偽造，但最壞只是繞過 IP 限制，同一 Email 的限制仍然有效。
  const ip = String(request.headers.get('x-real-ip') || '').trim().slice(0, 64);
  try {
    const { outcome } = await requestPasswordReset({
      email: typeof body?.email === 'string' ? body.email.slice(0, 254) : '',
      ip,
      lang: typeof body?.lang === 'string' ? body.lang : null,
    });
    console.log(JSON.stringify({ event: 'hr_password_reset_request', outcome }));
  } catch (error) {
    console.error('hr_password_reset_request_failed', error?.name || 'Error');
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

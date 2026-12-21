import { NextResponse } from 'next/server';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { confirmPasswordReset } from '@/lib/hr-password-reset-store';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

// 用重設連結的 token 設定新密碼。token 過期／已使用／不存在一律同一種錯誤代碼，
// 不區分原因；密碼規則錯誤回代碼，畫面文字由前端依語言顯示。
export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  let body = {};
  try { body = await request.json(); } catch { /* 空內容視為無效 token */ }
  try {
    const result = await confirmPasswordReset({
      token: typeof body?.token === 'string' ? body.token : '',
      password: typeof body?.password === 'string' ? body.password : '',
      confirm: typeof body?.confirm === 'string' ? body.confirm : '',
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400, headers: NO_STORE });
    console.log(JSON.stringify({ event: 'hr_password_reset_confirm', outcome: 'done' }));
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error('hr_password_reset_confirm_failed', error?.name || 'Error');
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
}

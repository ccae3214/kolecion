import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { ensureInboxSchema, listInbox, markInboxRead } from '@/lib/hr-inbox-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 站內通知收件匣：登入者只看得到自己（會員 id 取自登入身分）。
//   GET   → { items: [{ id, kind, payload, created_at, read_at }], unread }
//   PATCH { id } 或 { all: true } → 標記已讀

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensureInboxSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function memberContext() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  // 沒有會員資料列的管理者（例如 .env 設定的）沒有收件匣，回空清單。
  return { memberId: principal?.id ? Number(principal.id) : null };
}

export async function GET() {
  try {
    const ctx = await memberContext();
    if (ctx.error) return ctx.error;
    if (!ctx.memberId) return NextResponse.json({ items: [], unread: 0 });
    return NextResponse.json(await listInbox(pool, ctx.memberId));
  } catch (error) {
    console.error('hr_inbox_read_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '無法讀取通知。', code: 'server' }, { status: 500 });
  }
}

export async function PATCH(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  let body = null;
  try { body = await request.json(); } catch { /* 空內容 */ }
  if (!body || typeof body !== 'object') return NextResponse.json({ error: '請求內容不正確。', code: 'bad_body' }, { status: 400 });
  try {
    const ctx = await memberContext();
    if (ctx.error) return ctx.error;
    if (!ctx.memberId) return NextResponse.json({ ok: true, changed: 0 });
    const changed = await markInboxRead(pool, ctx.memberId, { id: body.id, all: body.all === true });
    return NextResponse.json({ ok: true, changed });
  } catch (error) {
    console.error('hr_inbox_update_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '更新失敗。', code: 'server' }, { status: 500 });
  }
}

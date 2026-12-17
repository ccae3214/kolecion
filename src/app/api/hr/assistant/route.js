import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { createRateLimiter } from '@/lib/hr-call-notify-core';
import { CHAT_ASSISTANT_COMMANDS, replyForChatAssistant } from '@/lib/hr-line-bot';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 聊天室小幫手：把 LINE bot 的查詢功能放進網站。回答範圍與 LINE 相同，一律依登入者身分過濾。
//   POST { command: 'cases'|'documents'|'tasks'|'training'|'identity'|'help' } 或 { text } （最多 100 字）, lang: 'zh'|'en'|'tl'
//   → { reply }
const limiter = createRateLimiter({ windowMs: 60000, max: 20 });
const COMMANDS = new Set([...Object.keys(CHAT_ASSISTANT_COMMANDS), 'identity', 'help']);
const fail = (error, code, status) => NextResponse.json({ error, code }, { status });

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return fail('請從本站提交資料。', 'origin', 403);
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  let body = null;
  try { body = await request.json(); } catch { /* 空內容 */ }
  if (!body || typeof body !== 'object') return fail('請求內容不正確。', 'bad_body', 400);
  const command = body.command === undefined ? undefined : String(body.command);
  if (command !== undefined && !COMMANDS.has(command)) return fail('不支援的指令。', 'bad_command', 400);
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    const who = principal?.id ? `m${principal.id}` : String(session.user.email || session.user.name || 'anon');
    if (!limiter.allow(who)) return fail('操作太頻繁，請稍後再試。', 'rate_limited', 429);
    const reply = await replyForChatAssistant(principal, { command, text: body.text }, ['zh', 'en', 'tl'].includes(body.lang) ? body.lang : 'zh');
    return NextResponse.json({ reply });
  } catch (error) {
    console.error('hr_assistant_failed', error?.code || error?.name || 'Error');
    return fail('小幫手暫時無法使用，請稍後再試。', 'server', 500);
  }
}

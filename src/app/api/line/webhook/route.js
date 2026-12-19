import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { loginCodeReplyForEvent } from '@/lib/hr-line-handoff-chat';
import { ensureLineSchema } from '@/lib/hr-schema';
import { lineMemberPrincipalLoader, syncLineLanguageOnce } from '@/lib/hr-line-language-sync';
import { ownLineIdReply } from '@/lib/hr-line-own-id';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function verifySignature(body, signature, secret) {
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  let received;
  try { received = Buffer.from(signature, 'base64'); }
  catch { return false; }
  return expected.length === received.length && timingSafeEqual(expected, received);
}

// 事件停在 processing 超過這段時間（行程當機、沒機會標 completed/failed），LINE 重送時就允許重新處理。
const STALE_PROCESSING_MINUTES = 2;

async function claimEvent(event) {
  const eventId = event.webhookEventId;
  if (!eventId) return true;
  const claimed = await query(`INSERT INTO hr_line_webhook_events(event_id,event_type,status,attempts)
    VALUES($1,$2,'processing',1)
    ON CONFLICT(event_id) DO UPDATE SET status='processing',attempts=hr_line_webhook_events.attempts+1,last_error=NULL,updated_at=NOW()
      WHERE hr_line_webhook_events.status='failed'
         OR (hr_line_webhook_events.status='processing'
             AND hr_line_webhook_events.updated_at < NOW() - make_interval(mins => $3::int))
    RETURNING event_id`, [eventId,event.type || 'unknown',STALE_PROCESSING_MINUTES]);
  return claimed.length > 0;
}

// 依 LINE 語言設定強制同步一次（每個 LINE 帳號只做一次，失敗不影響回覆）。
// 登入碼回覆前先同步語言。
async function syncLanguageForEvent(event) {
  const userId = event?.source?.userId;
  if (!userId || event.source?.type !== 'user') return;
  const isFollow = event.type === 'follow';
  const isText = event.type === 'message' && event.message?.type === 'text';
  if (!isFollow && !isText) return;
  await syncLineLanguageOnce(userId, lineMemberPrincipalLoader(userId));
}

async function sendReply(replyToken, content) {
  const accessToken = process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN;
  if (!accessToken) throw new Error('missing_messaging_access_token');
  const messages = Array.isArray(content)
    ? content
    : [typeof content === 'string' ? { type: 'text', text: content.slice(0,4500) } : content];
  const response = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ replyToken, messages }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`line_reply_failed_${response.status}`);
}

export async function POST(request) {
  const channelSecret = process.env.LINE_MESSAGING_CHANNEL_SECRET;
  if (!channelSecret) return NextResponse.json({ ok: false, message: 'LINE Messaging API 尚未設定。' }, { status: 503 });
  try {
    const rawBody = Buffer.from(await request.arrayBuffer());
    if (!verifySignature(rawBody, request.headers.get('x-line-signature'), channelSecret)) {
      return NextResponse.json({ ok: false, message: 'LINE 簽章驗證失敗。' }, { status: 401 });
    }
    const payload = JSON.parse(rawBody.toString('utf8'));
    if (!Array.isArray(payload.events)) return NextResponse.json({ ok: false, message: 'Webhook 格式不正確。' }, { status: 400 });

    if (payload.events.length) {
      await ensureLineSchema();
    }

    let replied = 0, duplicates = 0;
    for (const event of payload.events) {
      if (!(await claimEvent(event))) { duplicates += 1; continue; }
      try {
        await syncLanguageForEvent(event);
        // 桌面 App 的「LINE 聊天室傳驗證碼登入」：驗證碼訊息由這裡處理，不交給一般機器人流程。
        let text = ownLineIdReply(event);
        if (text === null) text = await loginCodeReplyForEvent(event);
        // LINE Bot 查詢與推播已移除（通知改走 Kolecion APP 推播＋站內收件匣）；這裡只保留登入碼流程。
        // 一般文字訊息回一則引導到 APP 的說明；貼圖、照片等非文字訊息不自動回覆。
        if (text === null && event.type === 'message' && event.message?.type === 'text') {
          text = '克雷迅 Kolecion 通知已改到 APP：請開啟 Kolecion APP 查看通知與查詢進度（kolecion.cc）。\nKolecion notifications have moved to the app: please open the Kolecion app (kolecion.cc) to see notifications and check your progress.';
        } else if (text === null && event.type !== 'message') {
          text = '克雷迅 Kolecion：請開啟 Kolecion APP（kolecion.cc）查看通知與進度。';
        }
        if (text && event.replyToken) {
          await sendReply(event.replyToken, text);
          replied += 1;
        }
        if (event.webhookEventId) await query(`UPDATE hr_line_webhook_events SET status='completed',last_error=NULL,updated_at=NOW() WHERE event_id=$1`, [event.webhookEventId]);
      } catch (error) {
        if (event.webhookEventId) await query(`UPDATE hr_line_webhook_events SET status='failed',last_error=$2,updated_at=NOW() WHERE event_id=$1`, [event.webhookEventId, String(error?.message || 'event_error').slice(0,100)]);
        throw error;
      }
    }
    return NextResponse.json({ ok: true, received: payload.events.length, replied, duplicates });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ ok: false, message: 'Webhook JSON 格式不正確。' }, { status: 400 });
    const errorCode = String(error?.message || '');
    console.error('hr_line_webhook_failed', /^line_reply_failed_/.test(errorCode) || errorCode === 'missing_messaging_access_token' ? errorCode : error?.name || 'Error');
    return NextResponse.json({ ok: false, message: 'LINE 回覆暫時失敗，請稍後重試。' }, { status: 502 });
  }
}
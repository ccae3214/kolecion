import pool, { query } from '@/lib/db';
import { migrateOnce } from './migrate-once.js';
import {
  RING_WINDOW_SECONDS, createRateLimiter, dispatchCallNotifications, dispatchChatNotifications, emailModeFrom, normalizeLanguage, publicOrigin, vapidSubject,
} from './hr-call-notify-core.js';
import { defaultLanguageForRole, emailChannelFor, isDeliverableEmail, mailConfigured, renderEmail, sendMailOrThrow } from './hr-mail.js';
import { normalizeVapidPrivateKey, normalizeVapidPublicKey } from './vapid-key.js';

// 來電通知（資料庫與實際送出的部分）。誰會被通知、文字怎麼寫在 hr-call-notify-core.js。
// 信令伺服器（server.js）在有人撥號時呼叫 globalThis.__hrCallNotifyHook（由 registerCallNotifyHook 在伺服器啟動時登記），
// 通知失敗只會記 log，不會影響通話本身。

export function ensurePushSchema() {
  return migrateOnce('push-subscriptions', async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_push_subscriptions (
      id BIGSERIAL PRIMARY KEY,
      member_key TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'zh',
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_push_subscriptions_key ON hr_push_subscriptions(member_key)');
  });
}

export function pushConfigured(env = process.env) {
  return !!(env.HR_PUSH_VAPID_PUBLIC_KEY && env.HR_PUSH_VAPID_PRIVATE_KEY);
}

const MAX_SUBSCRIPTIONS_PER_KEY = 5; // 同一個人最多登記 5 台裝置，超過時保留最近使用的

export async function saveSubscription(memberKey, subscription, { lang = 'zh', userAgent = '' } = {}) {
  await ensurePushSchema();
  // 同一個瀏覽器換人登入時，訂閱會改記到新的使用者名下（舊使用者不會再收到這台裝置的通知）
  await query(`INSERT INTO hr_push_subscriptions(member_key,endpoint,p256dh,auth,lang,user_agent) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT (endpoint) DO UPDATE SET member_key=EXCLUDED.member_key,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,
      lang=EXCLUDED.lang,user_agent=EXCLUDED.user_agent,last_seen_at=NOW()`,
  [memberKey, subscription.endpoint, subscription.p256dh, subscription.auth, normalizeLanguage(lang), String(userAgent).slice(0, 300)]);
  await query(`DELETE FROM hr_push_subscriptions WHERE member_key=$1 AND id NOT IN (
    SELECT id FROM hr_push_subscriptions WHERE member_key=$1 ORDER BY last_seen_at DESC, id DESC LIMIT ${MAX_SUBSCRIPTIONS_PER_KEY})`, [memberKey]);
}

// 瀏覽器換了訂閱網址（pushsubscriptionchange）：沿用舊裝置的語言設定，存好新的再刪掉舊的。
export async function replaceSubscription(memberKey, oldEndpoint, subscription, { lang = 'zh', userAgent = '' } = {}) {
  await ensurePushSchema();
  const previous = oldEndpoint && oldEndpoint !== subscription.endpoint
    ? (await query('SELECT lang FROM hr_push_subscriptions WHERE endpoint=$1 AND member_key=$2', [String(oldEndpoint), memberKey]))[0] : null;
  await saveSubscription(memberKey, subscription, { lang: previous?.lang || lang, userAgent });
  if (previous) await deleteSubscription(memberKey, oldEndpoint);
}

export async function deleteSubscription(memberKey, endpoint) {
  await ensurePushSchema();
  await query('DELETE FROM hr_push_subscriptions WHERE endpoint=$1 AND member_key=$2', [String(endpoint || ''), memberKey]);
}

export async function removeSubscription(endpoint) {
  await query('DELETE FROM hr_push_subscriptions WHERE endpoint=$1', [String(endpoint || '')]);
}

export async function subscriptionsFor(keys) {
  await ensurePushSchema();
  const rows = await query('SELECT member_key, endpoint, p256dh, auth, lang FROM hr_push_subscriptions WHERE member_key = ANY($1::text[])', [keys]);
  const map = new Map();
  for (const row of rows) map.set(row.member_key, [...(map.get(row.member_key) || []), row]);
  return map;
}

// 有 email 的人（網頁推播沒送到時的備援）：
//   member:<id>   → 會員表的 email
//   admin:<email> → 這個 email
// 語言：工作者用英文、其他用中文。
export async function emailTargetsFor(keys) {
  const targets = new Map();
  const ids = keys.map(key => /^member:(\d+)$/.exec(key)?.[1]).filter(Boolean);
  if (ids.length) {
    const members = await query(`SELECT id, email, role FROM hr_members
      WHERE active=TRUE AND id = ANY($1::bigint[]) AND COALESCE(email,'')<>''`, [ids]);
    for (const row of members) {
      const email = emailChannelFor(row);
      if (email) targets.set(`member:${row.id}`, { email, language: defaultLanguageForRole(row.role) });
    }
  }
  const adminEmails = new Map(keys.map(key => [key, /^admin:(.+@.+)$/.exec(String(key || ''))?.[1]?.trim().toLowerCase()])
    .filter(([, email]) => isDeliverableEmail(email)));
  for (const [key, email] of adminEmails) targets.set(key, { email, language: 'zh' });
  return targets;
}

function sendCallEmail(to, { subject, body }, language, env) {
  return sendMailOrThrow({ to, ...renderEmail({ lang: language, subject, body }) }, { env });
}

// 同一個人 10 分鐘內最多一封未接來電信（有人反覆撥號也不會洗信箱）。
const CALL_EMAIL_COOLDOWN_MS = 10 * 60 * 1000;
const callEmailSent = new Map();
function callEmailAllowed(key, now = Date.now()) {
  if (now - (callEmailSent.get(key) || 0) < CALL_EMAIL_COOLDOWN_MS) return false;
  callEmailSent.set(key, now);
  if (callEmailSent.size > 5000) for (const [id, time] of callEmailSent) if (now - time >= CALL_EMAIL_COOLDOWN_MS) callEmailSent.delete(id);
  return true;
}

let webPush = null;
export async function sendWebPush(subscription, payload, options = {}, env = process.env) {
  if (!pushConfigured(env)) throw new Error('web_push_not_configured');
  if (!webPush) { const mod = await import('web-push'); webPush = mod.default || mod; }
  return webPush.sendNotification(
    { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
    payload,
    { ...options, timeout: 8000, vapidDetails: { subject: vapidSubject(env), publicKey: normalizeVapidPublicKey(env.HR_PUSH_VAPID_PUBLIC_KEY) || env.HR_PUSH_VAPID_PUBLIC_KEY, privateKey: normalizeVapidPrivateKey(env.HR_PUSH_VAPID_PRIVATE_KEY) || env.HR_PUSH_VAPID_PRIVATE_KEY } },
  );
}

const limiter = createRateLimiter({ windowMs: 60000, max: 3 });

// call：{ roomId, callId, title, video, from, keys }（keys 是要通知的人）。
// 網頁推播沒送到時改寄 email（HR_CALL_EMAIL_NOTIFY=off 可關閉；寄信服務沒設定時不寄）。不再透過 LINE Bot 推播。
export async function notifyCall(call, env = process.env) {
  const pushEnabled = pushConfigured(env);
  const emailMode = mailConfigured(env) ? emailModeFrom(env) : 'off';
  if (!pushEnabled && emailMode === 'off') return null;
  const keys = (call.keys || []).filter(key => limiter.allow(key));
  return dispatchCallNotifications({
    keys, call, emailMode, pushEnabled, origin: publicOrigin(env),
    deps: {
      subscriptionsFor, sendPush: (sub, payload, options) => sendWebPush(sub, payload, options, env), removeSubscription,
      emailTargetsFor, sendEmail: (to, notice, language) => sendCallEmail(to, notice, language, env), emailAllowed: key => callEmailAllowed(key),
    },
  });
}

// 聊天室新訊息通知。message：{ roomId, title, from, body, keys }（keys 是聊天室裡「除了傳訊息的人以外」的人）。
// 頻率限制：同一個人在同一個聊天室一分鐘內最多 4 則推播（連續打字不洗版，同一個聊天室的通知會合併成一則）。
const chatLimiter = createRateLimiter({ windowMs: 60000, max: 4 });
export async function notifyChat(message, env = process.env) {
  const pushEnabled = pushConfigured(env);
  if (!pushEnabled) return null;
  const keys = (message.keys || []).filter(key => chatLimiter.allow(`${key}|${message.roomId}`));
  return dispatchChatNotifications({
    keys, call: message, pushEnabled, origin: publicOrigin(env),
    deps: {
      subscriptionsFor, sendPush: (sub, payload, options) => sendWebPush(sub, payload, options, env),
      removeSubscription,
    },
  });
}

// 伺服器啟動時登記（instrumentation-node.js）。信令伺服器每次有人撥號就呼叫它，不等結果。
export function registerCallNotifyHook() {
  if (globalThis.__hrCallNotifyHook) return;
  globalThis.__hrCallNotifyHook = call => {
    notifyCall(call).catch(error => console.error('hr_call_notify_failed', error?.name || 'Error', error?.message || ''));
  };
}

export { RING_WINDOW_SECONDS };

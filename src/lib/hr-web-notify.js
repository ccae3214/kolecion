// 系統通知的統一發送：站內收件匣（hr_inbox_notifications）＋網頁推播（hr_push_subscriptions），
// 沒收到網頁推播的人改寄 email（原本有 email 備援的通知維持）。不再透過 LINE Bot 推播；
// LINE 只保留登入。所有函式盡力而為：單一收件人失敗不影響其他人，也不丟出錯誤。
import { query } from './db.js';
import { defaultLanguageForRole, emailChannelFor, mailConfigured, sendTextMail } from './hr-mail.js';
import { buildNoticePayload, splitNoticeText } from './hr-inbox.js';

export const NOTICE_LANGS = ['zh', 'en', 'tl'];

async function defaultInbox() {
  const [{ default: pool }, store] = await Promise.all([import('./db.js'), import('./hr-inbox-store.js')]);
  return { create: (memberId, kind, payload) => store.createInboxNotice(pool, memberId, kind, payload) };
}

async function defaultWebPush() {
  const push = await import('./hr-call-notify-store.js');
  if (!push.pushConfigured()) return { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} };
  return { subscriptionsFor: push.subscriptionsFor, sendPush: push.sendWebPush, removeSubscription: push.removeSubscription };
}

const memberIdOf = recipient => {
  const id = Number(recipient?.id ?? recipient?.member_id ?? recipient?.memberId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * 對每位收件人發一則系統通知。
 * recipients: [{ id（會員 id，可省略）, role, email, ... }]；沒有會員 id 的人只能寄 email。
 * buildText(language, recipient) → 文字（第一行當標題）；回傳空字串代表這位不發。
 * options: { tag, url, seen, emailFallback（預設 true）, deps: { inbox, webPush, mail } }
 * @returns {Promise<number>} 實際送達（寫入收件匣或寄出 email）的人數
 */
export async function notifyMembersWeb(recipients, buildText, options = {}) {
  const deps = options.deps || {};
  const seen = options.seen || new Set();
  const tag = options.tag || 'hr-notice';
  const url = options.url || '/hr';
  const emailFallback = options.emailFallback !== false;
  const mail = deps.mail || (mailConfigured() ? (to, text, language) => sendTextMail(to, text, { lang: language }) : null);
  let inbox = deps.inbox || null;
  let web = deps.webPush || null;
  let sent = 0;
  for (const recipient of recipients || []) {
    const memberId = memberIdOf(recipient);
    const email = emailChannelFor(recipient);
    const target = memberId ? `member:${memberId}` : email ? `email:${email}` : null;
    if (!target || seen.has(target)) continue;
    // 先確認至少一種語言有文字，才占用 seen（同一次通知同一個人最多一則）。
    const texts = {};
    for (const language of NOTICE_LANGS) {
      try { texts[language] = String(buildText(language, recipient) || '').trim(); } catch { texts[language] = ''; }
    }
    if (!Object.values(texts).some(Boolean)) continue;
    seen.add(target);
    let stored = false;
    let delivered = 0;
    if (memberId) {
      if (options.inboxWrite !== false) try {
        inbox ||= await defaultInbox();
        await inbox.create(memberId, 'notice', buildNoticePayload(texts, { url, tag }));
        stored = true;
      } catch (error) { console.error('hr_inbox_write_failed', error?.message || 'Error'); }
      if (options.push !== false) try {
        web ||= await defaultWebPush();
        const subs = (await web.subscriptionsFor([`member:${memberId}`])).get(`member:${memberId}`) || [];
        for (const sub of subs) {
          const language = NOTICE_LANGS.includes(sub.lang) ? sub.lang : defaultLanguageForRole(recipient.role);
          const { title, body } = splitNoticeText(texts[language] || texts.zh || texts.en);
          if (!title) continue;
          const notice = { kind: 'notice', title, body, tag, url, roomId: 0, callId: '', ts: Date.now() };
          try { await web.sendPush(sub, JSON.stringify(notice), { TTL: 86400 }); delivered += 1; } catch (error) {
            if (error?.statusCode === 404 || error?.statusCode === 410) await web.removeSubscription(sub.endpoint).catch(() => {});
            else console.error('hr_web_notice_push_failed', error?.statusCode || error?.message || 'Error');
          }
        }
      } catch (error) { console.error('hr_web_notice_push_failed', error?.message || 'Error'); }
    }
    if (stored) sent += 1;
    // 沒收到網頁推播（沒開推播或推播失敗）時寄 email 備援；收件匣裡仍看得到同一則。
    if (emailFallback && email && mail && !delivered) {
      const language = defaultLanguageForRole(recipient.role);
      const text = texts[language] || texts.zh || texts.en;
      if (!text) continue;
      try { await mail(email, text.slice(0, 4900), language); if (!stored) sent += 1; } catch (error) {
        console.error('hr_web_notice_email_failed', error?.message || 'Error');
      }
    } else if (delivered && !stored) sent += 1;
  }
  return sent;
}

// 依 LINE userId／email 找出會員（帳號啟停、申請未通過等只有身分資訊的通知用）。
export async function findMemberRecipients({ lineUserId = null, email = null } = {}, run = query) {
  if (!lineUserId && !email) return [];
  const rows = await run(`SELECT id, role, email, line_user_id FROM hr_members
    WHERE ($1::text IS NOT NULL AND line_user_id=$1) OR ($2::text IS NOT NULL AND lower(email)=lower($2))
    ORDER BY id`, [lineUserId || null, email || null]);
  return rows || [];
}

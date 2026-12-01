// Email 通知（寄信服務：Resend）。給「有 email、沒有綁 LINE」的會員（Google 登入的會員就是這種）。
// 這個檔案不 import '@/…'，所以 node:test 可以直接測試。
//
// 設定（.env）：
//   RESEND_API_KEY  Resend 的 API key（re_ 開頭）。沒設定時不寄信，網站其他功能照常。
//   MAIL_FROM       寄件人，例如「Kolecion <noreply@kolecion.cc>」；網域要先在 Resend 驗證。
//   MAIL_REPLY_TO   選填：收件人按「回覆」時寄到哪裡（例如公司客服信箱）。
//   MAIL_TRANSPORT  選填：resend（預設）／log（不真的寄，只在 log 記一行，測試用）／off（關閉）。
// 原則：寄信失敗不得影響原本的操作；log 裡不寫完整信箱與信件內容。

// 不 import 其他模組：Docker 映像檔裡的通知 worker（scripts/hr-notification-worker.mjs）直接用 node 載入這個檔案。
const pick = (lang, zh, en, tl) => (lang === 'zh' ? zh : lang === 'tl' ? tl : en);

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

export function isDeliverableEmail(value) {
  const text = String(value || '').trim();
  return text.length > 3 && text.length <= 254 && EMAIL.test(text);
}

// 會員的 email 通道：有合法 email、而且沒有綁 LINE 才用 email（有 LINE 的維持 LINE／網頁推播，不重複寄）。
export function emailChannelFor(member) {
  if (!member || String(member.line_user_id || '').trim()) return null;
  return isDeliverableEmail(member.email) ? String(member.email).trim().toLowerCase() : null;
}

export function mailSettings(env = process.env) {
  const transport = String(env.MAIL_TRANSPORT || 'resend').trim().toLowerCase();
  const from = String(env.MAIL_FROM || '').trim();
  const replyTo = String(env.MAIL_REPLY_TO || '').trim();
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  if (transport === 'off') return { transport: 'off' };
  if (transport === 'log') return { transport: 'log', from: from || 'Kolecion <noreply@kolecion.cc>', replyTo };
  if (!apiKey || !from) return { transport: 'off' };
  return { transport: 'resend', apiKey, from, replyTo: isDeliverableEmail(replyTo) ? replyTo : '' };
}

export const mailConfigured = (env = process.env) => mailSettings(env).transport !== 'off';

// log 用：只留第一個字與網域，例如 m***@gmail.com
export function maskEmail(value) {
  const [name = '', domain = ''] = String(value || '').split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

export function emailOutcome(status) {
  if (status >= 200 && status < 300) return { status: 'sent', code: null };
  if (status === 429 || status >= 500) return { status: 'retry', code: `email_http_${status}` };
  return { status: 'failed', code: `email_http_${status}` };
}

const oneLine = (value, max) => String(value || '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

/**
 * 寄一封信。回傳 { status: 'sent'|'retry'|'failed', code }，不會丟出錯誤。
 * idempotencyKey：同一個 key 重送時 Resend 只會寄一次（通知 outbox 重試時用）。
 */
export async function sendMail({ to, subject, text, html, idempotencyKey = null }, { env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const settings = mailSettings(env);
  if (settings.transport === 'off') return { status: 'failed', code: 'email_not_configured' };
  if (!isDeliverableEmail(to)) return { status: 'failed', code: 'email_invalid_recipient' };
  const message = { to: String(to).trim(), subject: oneLine(subject, 200), text: String(text || ''), html: String(html || '') };
  if (settings.transport === 'log') {
    log(JSON.stringify({ event: 'hr_mail_log', to: maskEmail(message.to), subject: message.subject }));
    return { status: 'sent', code: null };
  }
  const headers = { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  try {
    const response = await fetchImpl(RESEND_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: settings.from, to: [message.to], subject: message.subject, text: message.text,
        ...(message.html ? { html: message.html } : {}),
        ...(settings.replyTo ? { reply_to: settings.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    return emailOutcome(response.status);
  } catch {
    return { status: 'retry', code: 'email_transport_error' };
  }
}

// 給「盡力而為」的呼叫端：沒寄成功就丟出錯誤（和 pushLineMessage 一樣），由呼叫端記 log。
export async function sendMailOrThrow(message, options) {
  const outcome = await sendMail(message, options);
  if (outcome.status !== 'sent') throw new Error(`email_send_failed_${outcome.code || 'unknown'}`);
  return outcome;
}

// ---- 信件範本（Kolecion 品牌樣式；中文／英文／菲律賓語）----

const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const URL_PATTERN = /https?:\/\/[^\s<>"']+/g;

function linkify(line) {
  let html = '';
  let last = 0;
  for (const match of line.matchAll(URL_PATTERN)) {
    html += escapeHtml(line.slice(last, match.index));
    const href = escapeHtml(match[0]);
    html += `<a href="${href}" style="color:#2563eb;word-break:break-all">${href}</a>`;
    last = match.index + match[0].length;
  }
  return html + escapeHtml(line.slice(last));
}

const safeActionUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
};

/**
 * 產生一封通知信：{ subject, text, html }。
 * body 是純文字（可多行，網址會變成連結）；actionUrl 有給就加一顆「開啟 Kolecion」按鈕。
 */
export function renderEmail({ lang = 'zh', subject, body = '', actionUrl = '', actionLabel = '' }) {
  const title = oneLine(subject, 200) || 'Kolecion';
  const lines = String(body || '').split(/\r?\n/);
  const action = safeActionUrl(actionUrl);
  const button = actionLabel || pick(lang, '開啟 Kolecion', 'Open Kolecion', 'Buksan ang Kolecion');
  const footer = pick(lang,
    '這是 Kolecion 系統自動寄出的通知信，請勿直接回覆。你收到這封信，是因為你的 Kolecion 帳號使用這個信箱登入，且沒有綁定 LINE。',
    'This is an automated notification from Kolecion. Please do not reply to this email. You are receiving it because your Kolecion account signs in with this email address and is not linked to LINE.',
    'Ito ay awtomatikong abiso mula sa Kolecion. Huwag sagutin ang email na ito. Natanggap mo ito dahil ang iyong Kolecion account ay nagsa-sign in gamit ang email na ito at hindi naka-link sa LINE.');
  const htmlLang = lang === 'zh' ? 'zh-Hant' : lang === 'tl' ? 'fil' : 'en';
  const paragraphs = lines.map(line => (line.trim() ? `<p style="margin:0 0 10px">${linkify(line)}</p>` : '<div style="height:8px"></div>')).join('');
  const html = `<!doctype html><html lang="${htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,'Segoe UI','Noto Sans TC','PingFang TC','Microsoft JhengHei',Arial,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
<tr><td style="background:#1e3a8a;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:700;letter-spacing:.5px">Kolecion</td></tr>
<tr><td style="padding:24px 24px 8px;font-size:18px;font-weight:700;line-height:1.5">${escapeHtml(title)}</td></tr>
<tr><td style="padding:8px 24px 8px;font-size:15px;line-height:1.7">${paragraphs}</td></tr>
${action ? `<tr><td style="padding:8px 24px 24px"><a href="${escapeHtml(action)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600">${escapeHtml(button)}</a></td></tr>` : ''}
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [title, '', ...lines, ...(action ? ['', `${button}: ${action}`] : []), '', '—', footer].join('\n');
  return { subject: title, text, html };
}

/**
 * 把 LINE 用的通知文字轉成信：第一行當主旨，其餘當內文（原本就是給人看的完整句子，不必另寫一份）。
 */
export function textToEmail(text, { lang = 'zh', actionUrl = '' } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const first = lines.findIndex(line => line.trim());
  if (first < 0) return null;
  const head = lines[first].trim();
  const rest = lines.slice(first + 1).join('\n').trim();
  // 只有一行的長句子：主旨用通用標題，整句放內文（避免主旨被信箱截斷）。
  const subject = rest || head.length <= 60 ? head : pick(lang, 'Kolecion 通知', 'Kolecion notification', 'Abiso mula sa Kolecion');
  return renderEmail({ lang, subject, body: rest || head, actionUrl });
}

// 信件裡「開啟網站」按鈕的網址：正式網址優先，本機開發網址不用。
export function siteUrl(env = process.env, path = '/hr') {
  for (const value of [env.APP_ORIGIN, env.NEXTAUTH_URL]) {
    try { const url = new URL(value); if (!/localhost|127\.0\.0\.1/i.test(url.hostname)) return new URL(path, url.origin).href; } catch { /* 沒設定或格式不對 */ }
  }
  return new URL(path, 'https://kolecion.cc').href;
}

// 把一則通知文字寄給一位會員（盡力而為：失敗丟出錯誤，由呼叫端記 log）。
export function sendTextMail(to, text, { lang = 'zh', env = process.env, fetchImpl, actionUrl } = {}) {
  const mail = textToEmail(text, { lang, actionUrl: actionUrl ?? siteUrl(env) });
  if (!mail) return Promise.reject(new Error('email_send_failed_empty'));
  return sendMailOrThrow({ to, ...mail }, { env, ...(fetchImpl ? { fetchImpl } : {}) });
}

// 沒有 LINE 語言設定的 email 會員：工作者用英文、其他用中文（與 LINE 通知的預設一致）。
export const defaultLanguageForRole = role => (role === 'worker' ? 'en' : 'zh');

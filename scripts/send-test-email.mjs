// 寄一封測試信，確認 email 通知的設定（MAIL_FROM，以及 Resend 或 SMTP）可以用。
// 用法：
//   docker-compose exec app node scripts/send-test-email.mjs 收件信箱 [zh|en|tl]
//   本機：node --env-file=.env scripts/send-test-email.mjs 收件信箱 [zh|en|tl]
// MAIL_TRANSPORT=log 時不會真的寄出，只在畫面印一行紀錄。
import { mailSettings, renderEmail, sendMail, siteUrl } from '../src/lib/hr-mail.js';

const [to, lang = 'zh'] = process.argv.slice(2);
if (!to) {
  console.error('用法：node scripts/send-test-email.mjs 收件信箱 [zh|en|tl]');
  process.exit(2);
}
const settings = mailSettings();
if (settings.transport === 'off') {
  console.error('寄信方式沒有設定：請在 .env 設定 MAIL_FROM，以及 RESEND_API_KEY 或 SMTP_HOST 那一組（或 MAIL_TRANSPORT=log 只做測試）。');
  process.exit(1);
}
const copy = {
  zh: { subject: '🔔 Kolecion 通知信測試', body: '看到這封信，代表 Kolecion 的 email 通知已經設定完成。\n沒綁 LINE 的會員（例如用 Google 登入的會員）會用這個方式收到通知。' },
  en: { subject: '🔔 Kolecion email notification test', body: 'If you can read this, Kolecion email notifications are set up.\nMembers without LINE (for example, those who sign in with Google) will receive notifications this way.' },
  tl: { subject: '🔔 Pagsubok ng email notification ng Kolecion', body: 'Kung nababasa mo ito, naka-set up na ang email notifications ng Kolecion.\nGanito makakatanggap ng abiso ang mga miyembrong walang LINE (halimbawa, ang mga nagsa-sign in gamit ang Google).' },
}[lang] || null;
if (!copy) {
  console.error('語言只能是 zh、en 或 tl');
  process.exit(2);
}
const outcome = await sendMail({ to, ...renderEmail({ lang, ...copy, actionUrl: siteUrl() }) });
console.log(JSON.stringify({ transport: settings.transport, from: settings.from, ...(settings.host ? { host: settings.host, port: settings.port } : {}), ...outcome }));
process.exit(outcome.status === 'sent' ? 0 : 1);

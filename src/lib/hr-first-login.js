import { query } from '@/lib/db';
import { notifyMembersWeb } from '@/lib/hr-web-notify';

// 會員「審核通過後第一次登入」時，發一則歡迎通知（收件匣＋網頁推播，沒收到推播時 email 備援；每位會員只發一次）。
// 以 hr_members.welcomed_at 記錄是否已發送；失敗不影響登入。

const ROLE_NAMES = {
  zh: { worker: '工作者', employer: '雇主', agency: '仲介', training_center: '訓練中心' },
  en: { worker: 'Worker', employer: 'Employer', agency: 'Agency', training_center: 'Training center' },
  tl: { worker: 'Manggagawa', employer: 'Employer', agency: 'Ahensya', training_center: 'Training center' },
};

// 快捷按鈕實際送出的永遠是「我的身分」（現有 LINE bot 已支援的指令），只有按鈕文字依語言不同。
const MENU_COMMAND = '我的身分';
const COPY = {
  zh: (type) => ({
    text: `🎉 歡迎使用！你已成功登入系統。\n\n會員類型：${type}\n之後與你有關的重要提醒，會透過 Kolecion APP 推播與站內通知提醒你。記得在 APP 裡開啟通知開關。`,
    label: '我的身分',
  }),
  en: (type) => ({
    text: `🎉 Welcome! You have signed in successfully.\n\nMember type: ${type}\nImportant reminders about your account will be sent through the Kolecion app and its in-app inbox. Remember to turn on notifications in the app.`,
    label: 'Member menu',
  }),
  tl: (type) => ({
    text: `🎉 Maligayang pagdating! Matagumpay kang nakapag-sign in.\n\nUri ng miyembro: ${type}\nIpapadala sa Kolecion app at sa inbox nito ang mahahalagang paalala tungkol sa iyong account. Huwag kalimutang i-on ang notifications sa app.`,
    label: 'Member menu',
  }),
};

export function buildWelcomeMessage(language, role) {
  const lang = COPY[language] ? language : 'zh';
  const type = ROLE_NAMES[lang][role] || ROLE_NAMES.en[role] || role;
  const { text, label } = COPY[lang](type);
  return [{
    type: 'text',
    text,
    quickReply: { items: [{ type: 'action', action: { type: 'message', label, text: MENU_COMMAND } }] },
  }];
}

// 寄給沒綁 LINE 的會員（例如 Google 登入）的歡迎信：不提 LINE 官方帳號與選單指令。
export function buildWelcomeEmailText(language, role) {
  const lang = COPY[language] ? language : 'zh';
  const type = ROLE_NAMES[lang][role] || ROLE_NAMES.en[role] || role;
  return {
    zh: `🎉 歡迎使用 Kolecion！
你已成功登入系統。
會員類型：${type}
之後與你有關的重要提醒，會透過 Kolecion APP 推播與站內通知提醒你。`,
    en: `🎉 Welcome to Kolecion!
You have signed in successfully.
Member type: ${type}
Important reminders about your account will be sent through the Kolecion app and its in-app inbox.`,
    tl: `🎉 Maligayang pagdating sa Kolecion!
Matagumpay kang nakapag-sign in.
Uri ng miyembro: ${type}
Ipapadala sa Kolecion app at sa inbox nito ang mahahalagang paalala tungkol sa iyong account.`,
  }[lang];
}

// 第一次部署時新增 welcomed_at 欄位，並把「已經有會員類型」的既有會員標記為已歡迎，
// 避免所有現有會員在下次登入時一起收到歡迎訊息。已存在欄位時只做一次便宜的檢查。
let columnReady = null;
function ensureWelcomeColumn(run) {
  columnReady ??= run(`DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'hr_members' AND column_name = 'welcomed_at') THEN
        ALTER TABLE hr_members ADD COLUMN welcomed_at TIMESTAMPTZ;
        UPDATE hr_members SET welcomed_at = NOW() WHERE role IS NOT NULL;
      END IF;
    END $$`).catch((error) => { columnReady = null; throw error; });
  return columnReady;
}

/**
 * @param {{ lineUserId?: string|null, email?: string|null }} identity 剛登入的帳號
 * @param {{ run?: Function, notify?: Function }} [deps] 測試用；正式環境不需傳入
 * @returns {Promise<number>} 實際發送的歡迎通知數
 */
export async function welcomeAfterFirstLogin({ lineUserId = null, email = null } = {}, deps = {}) {
  const run = deps.run || query;
  const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
  if (!lineUserId && !normalizedEmail) return 0;
  await ensureWelcomeColumn(run);

  // 一個 UPDATE 同時「判斷是否第一次」與「標記已歡迎」，同時登入也只會有一個請求拿到資料列。
  const claimed = await run(`UPDATE hr_members SET welcomed_at = NOW()
      WHERE welcomed_at IS NULL AND active = TRUE AND role IS NOT NULL
        AND role <> 'system_admin' AND COALESCE(admin_scope, 'none') <> 'system'
        AND (($1::text IS NOT NULL AND line_user_id = $1) OR ($2::text IS NOT NULL AND lower(email) = $2))
      RETURNING id, role, line_user_id, email`, [lineUserId, normalizedEmail]);

  const notify = deps.notify || ((recipients, build, options) => notifyMembersWeb(recipients, build, { ...options, deps }));
  let sent = 0;
  for (const row of claimed || []) {
    try {
      sent += await notify([row], language => buildWelcomeEmailText(language, row.role), { tag: 'hr-welcome' });
    } catch (error) {
      console.error('hr_first_login_welcome_notice_failed', error?.message || 'Error');
    }
  }
  return sent;
}

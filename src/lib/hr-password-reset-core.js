// 「忘記密碼」自助重設的純函式：token 產生／雜湊、效期與一次性判斷、
// 防帳號枚舉的資格判定、申請頻率限制、重設信件文案。
// 不引用 '@/…'，方便 node --test 直接載入測試（見 tests/hr-round3-16.test.mjs）。
// 資料庫與寄信在 hr-password-reset-store.js；這裡不碰資料庫、不寫 log。
import crypto from 'node:crypto';

// 重設連結效期：1 小時。夠使用者去信箱點開，又不讓外洩的連結活太久。
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
// 新密碼規則沿用既有會員密碼規則（至少 10 字元，見 passwords.js MIN_PASSWORD_LENGTH
// 與管理員建立／重設密碼的檢查）；上限是防 scrypt 被超長字串拖垮的 sanity cap。
export const RESET_MIN_PASSWORD_LENGTH = 10;
export const RESET_MAX_PASSWORD_LENGTH = 256;

// 申請頻率限制（滑動視窗）：同一 Email 每小時最多 3 次（擋信箱轟炸與 token 洗版）、
// 同一 IP 每小時最多 10 次（擋換 Email 輪流申請）。超過時對外回應不變（見下方枚舉防護），
// 只是不再寄信。nginx 對登入路徑另有每 IP 限速，兩者搭配。
export const RESET_RATE_LIMITS = {
  perEmail: { max: 3, windowMs: 60 * 60 * 1000 },
  perIp: { max: 10, windowMs: 60 * 60 * 1000 },
};

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// 32 bytes 隨機（256 bits 熵），base64url 43 字元；只出現在寄出的連結裡，資料庫只存雜湊。
export const newResetToken = () => crypto.randomBytes(32).toString('base64url');
export const isResetToken = value => typeof value === 'string' && TOKEN_PATTERN.test(value);
// 雜湊加用途前綴，避免與其他 token（例如 LINE 交接單）的雜湊混用。
export const hashResetToken = token => crypto.createHash('sha256').update(`password-reset:${String(token)}`).digest('hex');

export const normalizeResetEmail = value => String(value || '').trim().toLowerCase();

// 申請紀錄只存雜湊（Email／IP 都是個資，計數不需要原文）。
export const hashResetRequestKey = (kind, value) => crypto.createHash('sha256').update(`password-reset-request:${kind}:${String(value || '')}`).digest('hex');

/**
 * token 資料列目前的狀態：'valid' | 'expired' | 'used' | 'invalid'。
 * row: { expires_at, used_at }（Date 或可解析的時間字串）；找不到列（null）是 'invalid'。
 * 對外一律只回同一種錯誤，不區分原因，避免探測 token 是否存在過。
 */
export function resetTokenState(row, now = Date.now()) {
  if (!row) return 'invalid';
  if (row.used_at) return 'used';
  const expiresAt = row.expires_at instanceof Date ? row.expires_at.getTime() : Date.parse(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return 'expired';
  return 'valid';
}

/**
 * 頻率限制判斷：timestamps 是視窗內既有的申請時間（毫秒），已達上限就擋下這一次。
 * 純函式，呼叫端負責從資料庫撈時間、或在測試裡直接給陣列。
 */
export function isResetRateLimited(timestamps, now, { max, windowMs }) {
  const recent = (timestamps || []).filter(time => Number.isFinite(time) && now - time < windowMs && time <= now);
  return recent.length >= max;
}

/**
 * 這次申請要做什麼（防帳號枚舉的核心判定）：
 *   'send-reset'  寄重設連結
 *   'send-notice' 寄「此帳號沒有密碼」說明信（不含任何連結 token）
 *   'none'        什麼都不寄
 * 不論哪一種，API 對外都回同一份成功訊息，呼叫端不得把 action 洩漏給申請者。
 *
 * member: hr_members 的一列（或 null）；adminEmails: 環境變數管理員 Email 清單。
 * 管理員帳號（環境變數 ADMIN_EMAILS／HR_ADMIN_EMAILS、role=system_admin、
 * admin_scope=system）不走自助重設：權限最高，密碼由最高管理者／環境變數管理，
 * 避免信箱被入侵就直接接管全站。停用／已刪除帳號也不寄。
 * LINE／Google 登入帳號（沒有 password_hash）寄說明信：信只寄到帳號自己的信箱，
 * 不洩漏給申請者，又能讓本人知道該用 LINE／Google 登入，不必等一封永遠不會來的重設信。
 */
export function decideResetRequest({ member, email, adminEmails = [] } = {}) {
  const normalized = normalizeResetEmail(email);
  if (!normalized || !member) return { action: 'none', reason: 'no-member' };
  if (adminEmails.map(value => normalizeResetEmail(value)).includes(normalized)) return { action: 'none', reason: 'env-admin' };
  if (member.role === 'system_admin' || member.admin_scope === 'system') return { action: 'none', reason: 'system-admin' };
  if (!member.active || member.deleted_at) return { action: 'none', reason: 'inactive' };
  if (!member.password_hash) return { action: 'send-notice', reason: 'no-password' };
  return { action: 'send-reset', reason: 'password-account' };
}

/**
 * 新密碼檢查。回傳錯誤代碼或 null；畫面文字由前端依語言顯示，不在這裡寫死中文。
 * 'too-short' | 'too-long' | 'mismatch'
 */
export function validateNewPassword(password, confirm) {
  const value = typeof password === 'string' ? password : '';
  if (value.length < RESET_MIN_PASSWORD_LENGTH) return 'too-short';
  if (value.length > RESET_MAX_PASSWORD_LENGTH) return 'too-long';
  if (confirm !== undefined && value !== confirm) return 'mismatch';
  return null;
}

const pick = (lang, zh, en, tl) => (lang === 'zh' ? zh : lang === 'tl' ? tl : en);
export const normalizeResetLang = lang => (lang === 'zh' || lang === 'en' || lang === 'tl' ? lang : null);

/**
 * 重設信內容（給 hr-mail 的 renderEmail 用）：{ subject, body, actionUrl, actionLabel }。
 * body 不放 token 以外的敏感資料；連結只出現在 actionUrl 與內文同一條網址。
 */
export function passwordResetEmail({ lang = 'zh', resetUrl, ttlMinutes = RESET_TOKEN_TTL_MS / 60000 } = {}) {
  const language = normalizeResetLang(lang) || 'zh';
  return {
    subject: pick(language, '重設你的 Kolecion 密碼', 'Reset your Kolecion password', 'I-reset ang iyong Kolecion password'),
    body: [
      pick(language,
        '你（或有人使用你的 Email）申請重設 Kolecion 帳號密碼。請點下方按鈕設定新密碼：',
        'You (or someone using your email) asked to reset the password for your Kolecion account. Tap the button below to set a new password:',
        'Ikaw (o may gumamit ng iyong email) ang humiling na i-reset ang password ng iyong Kolecion account. Pindutin ang button sa ibaba para magtakda ng bagong password:'),
      '',
      resetUrl,
      '',
      pick(language,
        `連結 ${ttlMinutes} 分鐘內有效，只能使用一次；申請新的連結後，舊連結會失效。`,
        `The link is valid for ${ttlMinutes} minutes and can be used only once. Requesting a new link invalidates the old one.`,
        `Valid ang link sa loob ng ${ttlMinutes} minuto at isang beses lang magagamit. Kapag humiling ka ng bagong link, hindi na gagana ang luma.`),
      pick(language,
        '如果你沒有申請重設，請忽略這封信，你的密碼不會被更改。不要把連結轉給任何人，Kolecion 不會向你索取密碼。',
        'If you did not ask for this, ignore this email — your password will not change. Do not share the link with anyone; Kolecion will never ask for your password.',
        'Kung hindi ikaw ang humiling nito, huwag pansinin ang email na ito — hindi magbabago ang iyong password. Huwag ibigay ang link kaninuman; hindi hihingin ng Kolecion ang iyong password.'),
    ].join('\n'),
    actionUrl: resetUrl,
    actionLabel: pick(language, '設定新密碼', 'Set a new password', 'Magtakda ng bagong password'),
  };
}

/**
 * 無密碼帳號（LINE／Google 登入）的說明信：不含 token，只告訴本人正確的登入方式。
 */
export function passwordResetNoticeEmail({ lang = 'zh', loginUrl } = {}) {
  const language = normalizeResetLang(lang) || 'zh';
  return {
    subject: pick(language, '你的 Kolecion 帳號沒有密碼', 'Your Kolecion account has no password', 'Walang password ang iyong Kolecion account'),
    body: [
      pick(language,
        '你（或有人使用你的 Email）申請重設 Kolecion 帳號密碼，但這個帳號是使用 LINE 或 Google 登入的，沒有設定密碼，所以不需要（也無法）重設密碼。',
        'You (or someone using your email) asked to reset the password for your Kolecion account, but this account signs in with LINE or Google and has no password, so there is nothing to reset.',
        'Ikaw (o may gumamit ng iyong email) ang humiling na i-reset ang password ng iyong Kolecion account, pero ang account na ito ay nagsa-sign in gamit ang LINE o Google at walang password, kaya walang kailangang i-reset.'),
      '',
      pick(language,
        '請回到登入頁，改用 LINE 或 Google 登入。如果登入有問題，請聯絡官方 LINE@ 管理員。',
        'Please go back to the sign-in page and sign in with LINE or Google instead. If you still cannot sign in, contact the official LINE@ administrator.',
        'Bumalik sa sign-in page at mag-sign in gamit ang LINE o Google. Kung hindi ka pa rin makapag-sign in, makipag-ugnayan sa opisyal na LINE@ administrator.'),
      pick(language,
        '如果你沒有申請重設，請忽略這封信。',
        'If you did not ask for this, ignore this email.',
        'Kung hindi ikaw ang humiling nito, huwag pansinin ang email na ito.'),
    ].join('\n'),
    actionUrl: loginUrl,
    actionLabel: pick(language, '前往登入頁', 'Go to the sign-in page', 'Pumunta sa sign-in page'),
  };
}

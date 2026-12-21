import pool from '@/lib/db';
import { migrateOnce } from '@/lib/migrate-once';
import { ensureHrIdentitySchema, getAdminEmails } from '@/lib/hr-access';
import { hashPassword } from '@/lib/passwords';
import { clearLoginFailures } from '@/lib/login-rate-limit';
import { renderEmail, sendMail, siteUrl, defaultLanguageForRole } from '@/lib/hr-mail';
import {
  RESET_RATE_LIMITS, RESET_TOKEN_TTL_MS, decideResetRequest, hashResetRequestKey, hashResetToken,
  isResetRateLimited, isResetToken, newResetToken, normalizeResetEmail, normalizeResetLang,
  passwordResetEmail, passwordResetNoticeEmail, resetTokenState, validateNewPassword,
} from '@/lib/hr-password-reset-core';

// 忘記密碼自助重設（資料庫與寄信的部分；判定邏輯在 hr-password-reset-core.js）。
// 安全原則：
//   - 對外一律同一份成功回應（API 層處理），這裡不把「帳號存在與否」往外傳。
//   - token 只存 SHA-256 雜湊；原始 token 只出現在寄出的連結裡，不寫 log、不進操作紀錄。
//   - 效期 1 小時、一次性使用；新申請使舊 token 失效；重設成功使該會員所有 token 失效。
//   - 申請紀錄只存 Email／IP 的雜湊做頻率限制，超過一天就清掉。
export function ensurePasswordResetSchema() {
  return migrateOnce('hr-password-reset', async () => {
    await ensureHrIdentitySchema();
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_password_reset_tokens (
      id BIGSERIAL PRIMARY KEY,
      member_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_password_reset_tokens_member ON hr_password_reset_tokens(member_id, created_at DESC)');
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_password_reset_requests (
      id BIGSERIAL PRIMARY KEY,
      email_hash TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_password_reset_requests_email ON hr_password_reset_requests(email_hash, created_at DESC)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_password_reset_requests_ip ON hr_password_reset_requests(ip_hash, created_at DESC)');
  });
}

async function requestTimestamps(column, hash, windowMs) {
  const { rows } = await pool.query(
    `SELECT EXTRACT(EPOCH FROM created_at) * 1000 AS at FROM hr_password_reset_requests
     WHERE ${column}=$1 AND created_at > NOW() - ($2 || ' milliseconds')::interval`,
    [hash, String(windowMs)],
  );
  return rows.map(row => Number(row.at));
}

/**
 * 處理一次「忘記密碼」申請。回傳內部結果（只給 log／測試看，API 不得原樣回給申請者）：
 *   { outcome: 'sent-reset' | 'sent-notice' | 'skipped' | 'rate-limited' | 'mail-failed' }
 * 不論結果如何呼叫端都回同一份成功訊息，避免帳號枚舉。
 */
export async function requestPasswordReset({ email, ip = '', lang = null } = {}) {
  const normalized = normalizeResetEmail(email);
  if (!normalized) return { outcome: 'skipped' };
  await ensurePasswordResetSchema();
  await pool.query("DELETE FROM hr_password_reset_requests WHERE created_at < NOW() - INTERVAL '1 day'");
  await pool.query("DELETE FROM hr_password_reset_tokens WHERE expires_at < NOW() - INTERVAL '1 day'");

  const emailHash = hashResetRequestKey('email', normalized);
  const ipHash = hashResetRequestKey('ip', ip || 'unknown');
  const now = Date.now();
  const [emailTimes, ipTimes] = await Promise.all([
    requestTimestamps('email_hash', emailHash, RESET_RATE_LIMITS.perEmail.windowMs),
    requestTimestamps('ip_hash', ipHash, RESET_RATE_LIMITS.perIp.windowMs),
  ]);
  // 先記下這次申請再判斷寄不寄：被擋下的申請也算一次，擋住連續洗版。
  await pool.query('INSERT INTO hr_password_reset_requests(email_hash, ip_hash) VALUES($1,$2)', [emailHash, ipHash]);
  if (isResetRateLimited(emailTimes, now, RESET_RATE_LIMITS.perEmail)
    || isResetRateLimited(ipTimes, now, RESET_RATE_LIMITS.perIp)) {
    return { outcome: 'rate-limited' };
  }

  const { rows } = await pool.query(
    `SELECT id, email, display_name, password_hash, role, admin_scope, active, deleted_at, worker_id, employer_id
     FROM hr_members WHERE lower(email)=$1 LIMIT 1`,
    [normalized],
  );
  const member = rows[0] || null;
  const decision = decideResetRequest({ member, email: normalized, adminEmails: getAdminEmails() });
  if (decision.action === 'none') return { outcome: 'skipped' };

  const language = normalizeResetLang(lang) || defaultLanguageForRole(member.role);
  if (decision.action === 'send-notice') {
    const mail = renderEmail({ lang: language, ...passwordResetNoticeEmail({ lang: language, loginUrl: siteUrl(process.env, '/hr/login') }) });
    const result = await sendMail({ to: member.email, ...mail });
    return { outcome: result.status === 'sent' ? 'sent-notice' : 'mail-failed' };
  }

  const token = newResetToken();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 新申請使舊 token 失效：同一會員同時只有最新一條連結能用。
    await client.query('UPDATE hr_password_reset_tokens SET used_at=NOW() WHERE member_id=$1 AND used_at IS NULL', [member.id]);
    await client.query(
      'INSERT INTO hr_password_reset_tokens(member_id, token_hash, expires_at) VALUES($1,$2,$3)',
      [member.id, hashResetToken(token), new Date(now + RESET_TOKEN_TTL_MS)],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  const resetUrl = siteUrl(process.env, `/hr/reset-password?token=${token}`);
  const mail = renderEmail({ lang: language, ...passwordResetEmail({ lang: language, resetUrl }) });
  const result = await sendMail({ to: member.email, ...mail });
  if (result.status !== 'sent') {
    // 信沒寄出去就把剛發的 token 作廢，避免留一條本人沒收到的有效連結。
    await pool.query('UPDATE hr_password_reset_tokens SET used_at=NOW() WHERE token_hash=$1 AND used_at IS NULL', [hashResetToken(token)])
      .catch(() => {});
    return { outcome: 'mail-failed' };
  }
  return { outcome: 'sent-reset' };
}

/**
 * 用 token 設定新密碼。回傳 { ok: true } 或 { ok: false, error }，
 * error 是 'invalid-token'（過期／已用／不存在不區分）或密碼規則代碼。
 * 成功後：token 一次性失效、該會員其他 token 一併失效、清除登入失敗鎖定，
 * 並記操作紀錄（不記 token 與密碼）。既有 next-auth JWT session 無法即時撤銷
 * （無伺服器端 session 表），最長到 8 小時效期屆滿為止，見回報風險說明。
 */
export async function confirmPasswordReset({ token, password, confirm } = {}) {
  if (!isResetToken(token)) return { ok: false, error: 'invalid-token' };
  const passwordError = validateNewPassword(password, confirm);
  if (passwordError) return { ok: false, error: passwordError };
  await ensurePasswordResetSchema();

  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  let member = null;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT t.id, t.member_id, t.expires_at, t.used_at,
              m.email, m.display_name, m.role, m.admin_scope, m.active, m.deleted_at, m.worker_id, m.employer_id
       FROM hr_password_reset_tokens t JOIN hr_members m ON m.id=t.member_id
       WHERE t.token_hash=$1 FOR UPDATE OF t`,
      [hashResetToken(token)],
    );
    const row = rows[0] || null;
    // 申請後帳號被停用／刪除／升為系統管理者，連結一併失效（與申請時同一套資格判定）。
    const stillEligible = row && decideResetRequest({
      member: { ...row, password_hash: 'present' },
      email: row.email,
      adminEmails: getAdminEmails(),
    }).action === 'send-reset';
    if (!row || resetTokenState(row) !== 'valid' || !stillEligible) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'invalid-token' };
    }
    await client.query('UPDATE hr_members SET password_hash=$2, updated_at=NOW() WHERE id=$1', [row.member_id, passwordHash]);
    await client.query('UPDATE hr_password_reset_tokens SET used_at=NOW() WHERE member_id=$1 AND used_at IS NULL', [row.member_id]);
    await client.query('COMMIT');
    member = row;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  clearLoginFailures(member.email);
  await recordPasswordResetLog(member).catch(error => console.error('hr_password_reset_log_failed', error?.name || 'Error'));
  return { ok: true };
}

// 操作紀錄：工作者／雇主寫進各自的操作紀錄（與登入紀錄同一套）；其他角色寫系統管理員
// 操作紀錄表（actor 是會員本人）。只記「重設了密碼」，不記 token、密碼與 IP。
async function recordPasswordResetLog(member) {
  const entry = { action: 'password-reset', zh: '透過忘記密碼重設了登入密碼', en: 'Reset the sign-in password via forgot-password' };
  if (member.worker_id) {
    const { recordWorkerLog } = await import('@/lib/hr-worker-log');
    await recordWorkerLog({
      workerId: member.worker_id,
      principal: { role: 'worker', id: member.member_id, name: member.display_name },
      entry, targetType: 'password-reset',
    });
    return;
  }
  if (member.employer_id) {
    const { recordEmployerLog } = await import('@/lib/hr-employer-log');
    await recordEmployerLog({
      employerId: member.employer_id,
      principal: { role: 'employer', id: member.member_id, name: member.display_name },
      entry, targetType: 'password-reset',
    });
    return;
  }
  const { ensureAuditSchema } = await import('@/lib/hr-audit');
  await ensureAuditSchema();
  await pool.query(
    `INSERT INTO hr_admin_audit_log(actor_member_id, actor_name, actor_email, action, target_type, target_id, target_name, summary)
     VALUES($1,$2,$3,'password-reset','member',$1,$2,$4)`,
    [member.member_id, member.display_name || '', member.email || '', entry.zh],
  );
}

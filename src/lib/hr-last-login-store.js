// 最後登入時間（第四輪第 6 項）：登入成功時寫入 hr_members.last_login_at，
// 管理員在會員列表看得到誰最近有在用、誰的帳號可能已棄用。
// 欄位由 ensureHrIdentitySchema 建立；寫入失敗不影響登入。
import pool from '@/lib/db';

export const LAST_LOGIN_COLUMN_SQL =
  'ALTER TABLE hr_members ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ';

export async function recordLastLogin({ lineUserId = null, email = null } = {}, { db = pool } = {}) {
  try {
    if (lineUserId) {
      const result = await db.query(
        'UPDATE hr_members SET last_login_at=NOW() WHERE line_user_id=$1', [lineUserId]);
      if (result.rowCount) return result.rowCount;
    }
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return 0;
    const result = await db.query(
      'UPDATE hr_members SET last_login_at=NOW() WHERE lower(email)=$1', [normalized]);
    return result.rowCount || 0;
  } catch (error) {
    console.error('hr_last_login_write_failed', error?.name || 'Error');
    return 0;
  }
}

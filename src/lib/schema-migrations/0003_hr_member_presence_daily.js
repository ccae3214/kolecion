// 0003：每日上線時數彙總全新表＋全新功能，舊程式完全不碰它，
// 依 docs/SCHEMA_MIGRATIONS.md 的例外可與使用它的程式同一次部署。
// 只保存每日總秒數（Asia/Taipei 日期），不保存逐次上線時間軸、
// 頁面歷史或任何內容。member_key 與 hr_member_presence.presence_key
// 相同：一般會員 member:<id>，env 管理員為身分雜湊，不明文存
// email/LINE ID。保留 400 天，由 heartbeat 順手清理過期列。
export default {
  version: 3,
  name: '0003_hr_member_presence_daily',
  sql: `
CREATE TABLE IF NOT EXISTS hr_member_presence_daily (
  member_key TEXT NOT NULL,
  member_id BIGINT REFERENCES hr_members(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT,
  day DATE NOT NULL,
  online_seconds INTEGER NOT NULL DEFAULT 0 CHECK (online_seconds >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_key, day)
);
CREATE INDEX IF NOT EXISTS hr_member_presence_daily_day_idx
  ON hr_member_presence_daily (day);
CREATE INDEX IF NOT EXISTS hr_member_presence_daily_member_idx
  ON hr_member_presence_daily (member_id) WHERE member_id IS NOT NULL;
`,
};

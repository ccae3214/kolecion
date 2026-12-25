// 0002：線上會員 presence 全新表＋全新功能，舊程式完全不碰它，
// 依 docs/SCHEMA_MIGRATIONS.md 的例外可與使用它的程式同一次部署。
// 只保存目前狀態（一人一列、upsert 覆寫），不是行為歷史；
// 活動欄位只存遮罩後區段路徑與友善標籤，不存 query/內容/IP/user-agent。
export default {
  version: 2,
  name: '0002_hr_member_presence',
  sql: `
CREATE TABLE IF NOT EXISTS hr_member_presence (
  presence_key TEXT PRIMARY KEY,
  member_id BIGINT REFERENCES hr_members(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT,
  activity_path TEXT NOT NULL DEFAULT '/hr',
  activity_label_zh TEXT NOT NULL DEFAULT '',
  activity_label_en TEXT NOT NULL DEFAULT '',
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hr_member_presence_last_seen_idx
  ON hr_member_presence (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS hr_member_presence_member_idx
  ON hr_member_presence (member_id) WHERE member_id IS NOT NULL;
`,
};

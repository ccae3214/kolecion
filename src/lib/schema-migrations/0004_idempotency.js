// 0004：全系統冪等性補齊。
// - hr_idempotency_keys：通用 Idempotency-Key 快取（全新表，舊程式不碰它，
//   依 docs/SCHEMA_MIGRATIONS.md 例外可與使用它的程式同一次部署）。
//   actor_key 是會員 id 或身分雜湊字串，不明文存 email；回應快取 24 小時
//   由 claim 路徑順手清理。
// - hr_chat_messages.client_msg_id：聊天訊息前端產生的 UUID，
//   (room_id, sender_key, client_msg_id) partial unique，重送回既有訊息。
//   新欄位可空、舊程式不寫它，同一次部署安全；index 對既有列全是 NULL，
//   partial 條件排除，不需要去重既有資料。
// 注意：案件費用表不加 (case_id, fee_type) unique——手動新增同案同費目
// 多筆是現行允許行為，預設費用競態改在程式用 advisory lock 解。
export default {
  version: 4,
  name: '0004_idempotency',
  sql: `
CREATE TABLE IF NOT EXISTS hr_idempotency_keys (
  actor_key TEXT NOT NULL,
  route TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY (actor_key, route, idem_key)
);
CREATE INDEX IF NOT EXISTS hr_idempotency_keys_created_idx
  ON hr_idempotency_keys (created_at);
ALTER TABLE hr_chat_messages ADD COLUMN IF NOT EXISTS client_msg_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS hr_chat_messages_client_msg_unique
  ON hr_chat_messages (room_id, sender_key, client_msg_id)
  WHERE client_msg_id IS NOT NULL;
`,
};

// 版本化 DDL migration 註冊表（盲點 18）：一支 migration 一個編號檔，
// 檔名 NNNN_說明.js，export default { version, name, sql }，在這裡依序
// import 登記。用 JS 模組而不是 .sql 檔，是為了讓 Next 打包一定帶得到
// （.sql 用 fs 讀在 standalone／打包後路徑不保證存在）。
//
// 新增 migration 的規矩見 docs/SCHEMA_MIGRATIONS.md，重點：
//   - 編號只增不改、已套用的永遠不編輯（checksum 會擋下），寫錯就加新編號修。
//   - 新欄位先加後用、分兩次部署；DDL 本身寫冪等（IF NOT EXISTS 等）。
//   - backfill 跟 DDL 分開想：用 watermark 只跑一次、savepoint 隔離失敗。
import baseline from './0001_baseline_ensure_schema.js';
import hrMemberPresence from './0002_hr_member_presence.js';
import hrMemberPresenceDaily from './0003_hr_member_presence_daily.js';
import idempotency from './0004_idempotency.js';

export const SCHEMA_MIGRATIONS = [
  baseline,
  hrMemberPresence,
  hrMemberPresenceDaily,
  idempotency,
  // 0005 起的新 DDL 依序加在這裡。
];

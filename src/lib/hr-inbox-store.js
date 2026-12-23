// 站內通知的資料庫操作。每個人只能讀／標記自己的通知（member_id 一定來自登入者，不接受前端傳入）。
import { migrateOnce } from './migrate-once.js';
import { INBOX_KINDS, INBOX_LIST_LIMIT } from './hr-inbox.js';

export function ensureInboxSchema(db) { return migrateOnce('inbox', () => migrateInboxSchema(db)); }

async function migrateInboxSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS hr_inbox_notifications (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_inbox_member ON hr_inbox_notifications(member_id, id DESC)');
  // 未讀數每次輪詢都算（member_id + read_at IS NULL），partial index 只含未讀列。
  await db.query('CREATE INDEX IF NOT EXISTS hr_inbox_member_unread ON hr_inbox_notifications(member_id) WHERE read_at IS NULL');
  // 費用只給系統管理員看：清掉舊的費用到期通知（非管理員收件匣），無關通知不動。
  // 已送出的 web push／email 無法收回；費用提醒不經 outbox，無待送列需取消。
  const cleaned = await db.query(`DELETE FROM hr_inbox_notifications n USING hr_members m
    WHERE m.id=n.member_id AND m.role<>'admin' AND n.payload->>'tag'='hr-case-fee-due'`).catch(() => null);
  if (cleaned?.rowCount) console.info('hr_case_fee_inbox_cleaned', cleaned.rowCount);
}

export async function createInboxNotice(db, memberId, kind, payload) {
  if (!INBOX_KINDS.includes(kind)) throw new Error('bad_inbox_kind');
  await ensureInboxSchema(db);
  const inserted = await db.query('INSERT INTO hr_inbox_notifications(member_id,kind,payload) VALUES($1,$2,$3::jsonb) RETURNING id',
    [Number(memberId), kind, JSON.stringify(payload || {})]);
  return inserted.rows?.[0]?.id ?? null;
}

export async function listInbox(db, memberId) {
  const id = Number(memberId);
  if (!Number.isSafeInteger(id) || id <= 0) return { items: [], unread: 0 };
  const rows = (await db.query(`SELECT id,kind,payload,created_at,read_at FROM hr_inbox_notifications WHERE member_id=$1 ORDER BY id DESC LIMIT ${INBOX_LIST_LIMIT}`, [id])).rows || [];
  const unread = (await db.query('SELECT count(*)::int AS n FROM hr_inbox_notifications WHERE member_id=$1 AND read_at IS NULL', [id])).rows?.[0]?.n || 0;
  return { items: rows, unread };
}

// { id } 標記單則已讀；{ all: true } 全部已讀。
export async function markInboxRead(db, memberId, { id, all } = {}) {
  const member = Number(memberId);
  if (!Number.isSafeInteger(member) || member <= 0) return 0;
  if (all === true) return (await db.query('UPDATE hr_inbox_notifications SET read_at=NOW() WHERE member_id=$1 AND read_at IS NULL', [member])).rowCount || 0;
  const item = Number(id);
  if (!Number.isSafeInteger(item) || item <= 0) return 0;
  return (await db.query('UPDATE hr_inbox_notifications SET read_at=NOW() WHERE id=$1 AND member_id=$2 AND read_at IS NULL', [item, member])).rowCount || 0;
}

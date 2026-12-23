import { randomUUID } from 'node:crypto';
import { migrateOnce } from './migrate-once.js';
import { emailChannelFor, mailConfigured, renderEmail, sendMail } from './hr-mail.js';
import { buildNoticePayload, splitNoticeText } from './hr-inbox.js';
import { normalizeVapidPrivateKey, normalizeVapidPublicKey } from './vapid-key.js';
import { adminEmailsFromEnv } from './hr-config.js';

// No provider calls inside business transactions. Only this new table is added.
export function ensureNotificationSchema(pool) { return migrateOnce('notifications', () => initializeNotificationSchema(pool)); }
async function initializeNotificationSchema(pool) {
  const db = await pool.connect();
  try {
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(729103)');
  await db.query(`CREATE TABLE IF NOT EXISTS hr_notification_outbox (
    id BIGSERIAL PRIMARY KEY,
    event_key TEXT NOT NULL,
    subject_member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL,
    recipient_member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL,
    recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('member','environment')),
    recipient_line_id TEXT NOT NULL,
    delivery_key UUID NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','retry','sent','failed','cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lease_until TIMESTAMPTZ,
    lease_key UUID,
    last_error_code TEXT,
    attempt_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    UNIQUE(event_key,recipient_line_id)
  )`);
  await db.query(`CREATE INDEX IF NOT EXISTS hr_notification_outbox_due ON hr_notification_outbox(next_attempt_at)
    WHERE status IN ('pending','retry','processing')`);
  // 通道：web（收件匣＋網頁推播，recipient_line_id 存去重 key「web:<會員id>」或「admin:<LINE id>」）、
  // email（收件信箱放 recipient_email，key 存「email:<信箱>」）。舊的 line 列不再送出，直接取消。
  await db.query(`ALTER TABLE hr_notification_outbox ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'web'`);
  await db.query(`DO $$ BEGIN
    ALTER TABLE hr_notification_outbox DROP CONSTRAINT IF EXISTS hr_notification_outbox_channel_check;
    ALTER TABLE hr_notification_outbox ADD CONSTRAINT hr_notification_outbox_channel_check CHECK (channel IN ('web','email','line'));
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  await db.query('ALTER TABLE hr_notification_outbox ADD COLUMN IF NOT EXISTS recipient_email TEXT');
  // 系統狀態頁依 status 計數（failed 不在 due partial index 裡）。
  await db.query('CREATE INDEX IF NOT EXISTS hr_notification_outbox_status ON hr_notification_outbox(status, updated_at DESC)');
  // 積壓指標（PR3）：分通道待送數＋最老 created_at，只索引待送列。
  await db.query(`CREATE INDEX IF NOT EXISTS hr_notification_outbox_backlog ON hr_notification_outbox(channel, created_at)
    WHERE status IN ('pending','retry')`);
  await db.query(`UPDATE hr_notification_outbox SET status='cancelled',last_error_code='channel_removed',updated_at=NOW()
    WHERE channel='line' AND status IN ('pending','retry','processing')`);
  await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
  finally { db.release(); }
}

export const notificationAuthority = (env = process.env) => ({
  // 與 hr-access 同口徑：placeholder admin@example.com 不計為管理員（hr-config.js）。
  adminEmails: adminEmailsFromEnv(env),
  rootLineIds: (env.HR_ADMIN_LINE_USER_IDS || '').split(',').map(x => x.trim()).filter(Boolean),
});

export function isNotificationAdmin(member, authority) {
  return !!member && (authority.rootLineIds.includes(member.line_user_id)
    || authority.adminEmails.includes(String(member.email || '').trim().toLowerCase())
    || (member.active === true && member.admin_scope === 'system'));
}

export async function enqueueMemberRequest(client, memberId, authority, options = {}) {
  const rows = await client.query(`SELECT id,email,line_user_id,active,admin_scope FROM hr_members
    WHERE (active=TRUE AND admin_scope='system') OR lower(email)=ANY($1::text[]) OR line_user_id=ANY($2::text[])`,
  [authority.adminEmails, authority.rootLineIds]);
  const admins = rows.rows.filter(member => isNotificationAdmin(member, authority));
  const ids = [];
  const insert = async (recipientId, kind, key, channel, email = null) => {
    const saved = await client.query(`INSERT INTO hr_notification_outbox(event_key,subject_member_id,recipient_member_id,recipient_kind,recipient_line_id,delivery_key,channel,recipient_email)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(event_key,recipient_line_id) DO NOTHING RETURNING id`,
    [`member-request:${memberId}`, memberId, recipientId, kind, key, randomUUID(), channel, email]);
    ids.push(...saved.rows.map(row => row.id));
  };
  // 資料庫裡的管理員：收件匣＋網頁推播（沒收到推播時 dispatch 會改寄 email）。
  for (const member of admins) await insert(member.id, 'member', `web:${member.id}`, 'web');
  const coveredLineIds = new Set(admins.map(member => member.line_user_id).filter(Boolean));
  const coveredEmails = new Set(admins.map(member => String(member.email || '').trim().toLowerCase()).filter(Boolean));
  // 環境設定的最高管理員不在會員表：LINE 帳號用 admin:<id> 的推播訂閱 key；email 直接寄信。
  for (const lineId of authority.rootLineIds) {
    if (!coveredLineIds.has(lineId)) await insert(null, 'environment', `admin:${lineId}`, 'web');
  }
  if (options.email ?? mailConfigured()) {
    for (const email of authority.adminEmails) {
      if (!coveredEmails.has(email) && emailChannelFor({ email })) await insert(null, 'environment', `email:${email}`, 'email', email);
    }
  }
  return ids;
}

export class MemberRequestConflict extends Error {}

// 申請的仲介要存在、啟用中，且類型符合（工作者 → 菲律賓仲介、雇主 → 台灣仲介）。
const AGENCY_TYPE_FOR_ROLE = { worker: 'philippines', employer: 'taiwan' };
async function assertRequestedAgency(client, requestedAgencyId, requestedRole) {
  if (!requestedAgencyId) return;
  const agency = await client.query(`SELECT id FROM hr_agencies WHERE id=$1 AND active=TRUE
        AND ($2::text IS NULL OR agency_type=$2) FOR SHARE`, [requestedAgencyId, AGENCY_TYPE_FOR_ROLE[requestedRole] || null]);
  if (!agency.rowCount) throw new MemberRequestConflict();
}

// 已有尚未核准的帳號就更新申請內容，否則新建一筆沒有角色的會員。
function saveMemberRequest(client, previous, { email, lineUserId, displayName, requestedRole, requestedAgencyId, requestedInfo = null }) {
  const info = requestedInfo ? JSON.stringify(requestedInfo) : null;
  return previous
    ? client.query(`UPDATE hr_members SET requested_role=$2,requested_agency_id=$3,requested_info=$4::jsonb,updated_at=NOW()
          WHERE id=$1 AND role IS NULL RETURNING id,requested_role,requested_agency_id`, [previous.id, requestedRole, requestedAgencyId, info])
    : client.query(`INSERT INTO hr_members(email,line_user_id,display_name,role,requested_role,requested_agency_id,requested_info,active)
          VALUES($1,$2,$3,NULL,$4,$5,$6::jsonb,TRUE) RETURNING id,requested_role,requested_agency_id`, [email, lineUserId, displayName, requestedRole, requestedAgencyId, info]);
}

export async function submitMemberRequest(pool, request, authority) {
  const { email, lineUserId, requestedRole, requestedAgencyId } = request;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serializes same-identity submissions before an unbound member exists, without merging identities.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,729102))', [lineUserId || email]);
    const found = await client.query(`SELECT id,role,active,requested_role FROM hr_members
      WHERE ($1::text IS NOT NULL AND lower(email)=lower($1)) OR ($2::text IS NOT NULL AND line_user_id=$2) FOR UPDATE`, [email, lineUserId]);
    if (found.rowCount > 1 || found.rows.some(row => row.role || !row.active)) throw new MemberRequestConflict();
    const previous = found.rows[0];
    await assertRequestedAgency(client, requestedAgencyId, requestedRole);
    const saved = await saveMemberRequest(client, previous, request);
    if (!saved.rowCount) throw new MemberRequestConflict();
    const notificationIds = previous?.requested_role ? [] : await enqueueMemberRequest(client, saved.rows[0].id, authority);
    await client.query('COMMIT');
    return { member: saved.rows[0], notificationIds };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

export function renderRequestNotification(baseUrl, memberId, language = 'zh') {
  const url = new URL('/hr', baseUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('notification_configuration');
  url.searchParams.set('memberRequest', String(memberId));
  const labels = {
    zh: '有新的會員申請等待審核。請登入管理系統查看。',
    en: 'A new membership request needs review. Sign in to the administration site.',
    tl: 'May bagong aplikasyon sa membership na kailangang suriin. Mag-sign in sa administration site.',
  };
  return `${labels[language] || labels.zh}\n${url.href}`;
}

// 給管理員的通知信（只放審核頁連結，不放申請人資料）。
export function renderRequestEmail(baseUrl, memberId, language = 'zh') {
  const url = new URL('/hr', baseUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('notification_configuration');
  url.searchParams.set('memberRequest', String(memberId));
  const lang = ['zh', 'en', 'tl'].includes(language) ? language : 'zh';
  const copy = {
    zh: { subject: '有新的會員申請等待審核', body: '有新的會員申請等待審核。請登入 Kolecion 管理系統查看並審核。', action: '前往審核' },
    en: { subject: 'A new membership request needs review', body: 'A new membership request needs review. Sign in to the Kolecion administration site to review it.', action: 'Review request' },
    tl: { subject: 'May bagong aplikasyon sa membership na kailangang suriin', body: 'May bagong aplikasyon sa membership na kailangang suriin. Mag-sign in sa Kolecion administration site para suriin ito.', action: 'Suriin ang aplikasyon' },
  }[lang];
  return renderEmail({ lang, subject: copy.subject, body: copy.body, actionUrl: url.href, actionLabel: copy.action });
}

function requestTexts(baseUrl, memberId) {
  return { zh: renderRequestNotification(baseUrl, memberId, 'zh'), en: renderRequestNotification(baseUrl, memberId, 'en'), tl: renderRequestNotification(baseUrl, memberId, 'tl') };
}

let webPushLib = null;
async function sendPushToSubscriptions(pool, key, texts, url) {
  const env = process.env;
  if (!env.HR_PUSH_VAPID_PUBLIC_KEY || !env.HR_PUSH_VAPID_PRIVATE_KEY) return 0;
  const subs = (await pool.query('SELECT endpoint,p256dh,auth,lang FROM hr_push_subscriptions WHERE member_key=$1', [key])).rows || [];
  if (!subs.length) return 0;
  if (!webPushLib) { const mod = await import('web-push'); webPushLib = mod.default || mod; }
  let delivered = 0;
  for (const sub of subs) {
    const language = ['zh', 'en', 'tl'].includes(sub.lang) ? sub.lang : 'zh';
    const { title, body } = splitNoticeText(texts[language]);
    const notice = { kind: 'notice', title, body, tag: 'hr-member-request', url, roomId: 0, callId: '', ts: Date.now() };
    try {
      await webPushLib.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(notice),
        { TTL: 86400, timeout: 8000, vapidDetails: { subject: env.HR_PUSH_SUBJECT || 'https://kolecion.cc', publicKey: normalizeVapidPublicKey(env.HR_PUSH_VAPID_PUBLIC_KEY) || env.HR_PUSH_VAPID_PUBLIC_KEY, privateKey: normalizeVapidPrivateKey(env.HR_PUSH_VAPID_PRIVATE_KEY) || env.HR_PUSH_VAPID_PRIVATE_KEY } },
      );
      delivered += 1;
    } catch (error) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await pool.query('DELETE FROM hr_push_subscriptions WHERE endpoint=$1', [sub.endpoint]).catch(() => {});
      }
    }
  }
  return delivered;
}

async function validateDelivery(db, row, authority) {
  const subject = await db.query('SELECT role,active,requested_role FROM hr_members WHERE id=$1', [row.subject_member_id]);
  if (!subject.rows[0]?.active || subject.rows[0].role || !subject.rows[0].requested_role) return false;
  if (row.channel === 'email') return validateEmailRecipient(db, row, authority);
  if (row.channel !== 'web') return false;
  if (row.recipient_kind === 'environment') return row.recipient_line_id.startsWith('admin:')
    && authority.rootLineIds.includes(row.recipient_line_id.slice('admin:'.length));
  const target = await db.query('SELECT email,line_user_id,active,admin_scope FROM hr_members WHERE id=$1', [row.recipient_member_id]);
  return row.recipient_line_id === `web:${row.recipient_member_id}` && isNotificationAdmin(target.rows[0], authority);
}

async function validateEmailRecipient(db, row, authority) {
  const email = String(row.recipient_email || '').trim().toLowerCase();
  if (!email || row.recipient_line_id !== `email:${email}`) return false;
  if (row.recipient_kind === 'environment') return authority.adminEmails.includes(email);
  const target = await db.query('SELECT email,line_user_id,active,admin_scope FROM hr_members WHERE id=$1', [row.recipient_member_id]);
  return String(target.rows[0]?.email || '').trim().toLowerCase() === email && isNotificationAdmin(target.rows[0], authority);
}

// 預設值只在沒有提供（undefined）時套用，與原本的參數預設值行為一致。
function dispatchOptions(options = {}) {
  const or = (value, fallback) => (value === undefined ? fallback() : value);
  return {
    authority: or(options.authority, () => notificationAuthority()),
    baseUrl: or(options.baseUrl, () => process.env.APP_ORIGIN || process.env.NEXTAUTH_URL),
    send: or(options.send, () => null),
    sendEmail: or(options.sendEmail, () => null),
    mailEnabled: or(options.mailEnabled, () => mailConfigured()),
    ids: or(options.ids, () => null),
    limit: or(options.limit, () => 5),
  };
}

// 這次可以送的通道：web（收件匣＋網頁推播，一律可送）、email（寄信服務有設定或測試用 sendEmail）。
function availableChannels({ sendEmail, mailEnabled }) {
  return ['web', ...((sendEmail || mailEnabled) ? ['email'] : [])];
}

// Validate configuration before claiming: do not burn retries while the environment is unconfigured.
function configurationMissing(config) {
  if (!availableChannels(config).length || !config.baseUrl) return true;
  try { renderRequestNotification(config.baseUrl, 1); return false; } catch { return true; }
}

async function claimDueNotifications(pool, ids, batchLimit, lease, channels) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE hr_notification_outbox SET status='failed',last_error_code='attempts_exhausted',updated_at=NOW(),
      attempt_history=attempt_history || jsonb_build_array(jsonb_build_object('at',NOW(),'status','failed','code','attempts_exhausted'))
      WHERE status='processing' AND lease_until<NOW() AND attempts>=5 AND ($1::bigint[] IS NULL OR id=ANY($1::bigint[]))`, [ids]);
    const claimed = (await client.query(`WITH due AS (
      SELECT id FROM hr_notification_outbox WHERE attempts<5 AND ($1::bigint[] IS NULL OR id=ANY($1::bigint[])) AND channel=ANY($5::text[])
        AND ((status IN ('pending','retry') AND next_attempt_at<=NOW()) OR (status='processing' AND lease_until<NOW()))
      ORDER BY id FOR UPDATE SKIP LOCKED LIMIT $2
    ) UPDATE hr_notification_outbox n SET status='processing',attempts=n.attempts+1,lease_key=$3,
      lease_until=NOW()+($4::integer*INTERVAL '1 second'),updated_at=NOW() FROM due WHERE n.id=due.id RETURNING n.*`,
    [ids, batchLimit, lease, Math.max(30, batchLimit * 10 + 5), channels])).rows;
    await client.query('COMMIT');
    return claimed;
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { client.release(); }
}

const TRANSPORT_STATUSES = ['sent', 'retry', 'failed'];

// 送出一筆通知，回傳 { status, code }；送出前再確認申請與收件人仍然有效。
async function deliverNotification(pool, row, { authority, baseUrl, send, sendEmail }) {
  try {
    if (!(await validateDelivery(pool, row, authority))) return { status: 'cancelled', code: 'recipient_or_request_changed' };
    if (row.channel === 'email') {
      const mail = renderRequestEmail(baseUrl, row.subject_member_id, 'zh');
      const outcome = sendEmail ? await sendEmail(row, mail) : await sendMail({ to: row.recipient_email, ...mail, idempotencyKey: row.delivery_key });
      return TRANSPORT_STATUSES.includes(outcome?.status) ? outcome : { status: 'failed', code: 'invalid_transport_result' };
    }
    const texts = requestTexts(baseUrl, row.subject_member_id);
    const url = `/hr?memberRequest=${row.subject_member_id}`;
    if (send) {
      const outcome = await send(row, texts);
      return TRANSPORT_STATUSES.includes(outcome?.status) ? outcome : { status: 'failed', code: 'invalid_transport_result' };
    }
    let delivered = 0;
    if (row.recipient_member_id) {
      // 收件匣一定寫入；寫入失敗視為暫時錯誤重試（推播可能已送，重試會再推一次，可接受）。
      const { ensureInboxSchema, createInboxNotice } = await import('./hr-inbox-store.js');
      await ensureInboxSchema(pool);
      await createInboxNotice(pool, row.recipient_member_id, 'notice', buildNoticePayload(texts, { url, tag: 'hr-member-request' }));
      delivered = await sendPushToSubscriptions(pool, `member:${row.recipient_member_id}`, texts, url);
      if (!delivered) {
        const target = await pool.query('SELECT email FROM hr_members WHERE id=$1', [row.recipient_member_id]);
        const email = emailChannelFor(target.rows[0] || {});
        if (email && mailConfigured()) {
          const mail = renderRequestEmail(baseUrl, row.subject_member_id, 'zh');
          await sendMail({ to: email, ...mail, idempotencyKey: row.delivery_key }).catch(() => {});
        }
      }
    } else {
      delivered = await sendPushToSubscriptions(pool, row.recipient_line_id, texts, url);
    }
    return { status: 'sent', code: null };
  } catch { return { status: 'retry', code: 'transport_or_store_error' }; }
}

// Only fixed safe codes are persisted; never serialize provider exceptions or message payloads.
const SAFE_CODE = /^(channel_removed|email_http_\d{3}|smtp_\d{3}|smtp_auth_failed|email_transport_error|email_not_configured|email_invalid_recipient|recipient_or_request_changed|transport_or_store_error|attempts_exhausted|invalid_transport_result)$/;

async function saveNotificationOutcome(pool, row, lease, outcome) {
  const safeCode = SAFE_CODE.test(outcome.code || '') ? outcome.code : null;
  const saved = await pool.query(`UPDATE hr_notification_outbox SET status=$3,last_error_code=$4,
      next_attempt_at=NOW()+($5::integer*INTERVAL '1 second'),lease_until=NULL,lease_key=NULL,
      sent_at=CASE WHEN $3='sent' THEN NOW() ELSE sent_at END,updated_at=NOW(),
      attempt_history=attempt_history || jsonb_build_array(jsonb_build_object('at',NOW(),'status',$3::text,'code',$4::text,'attempt',attempts))
      WHERE id=$1 AND status='processing' AND lease_key=$2 RETURNING id`,
  [row.id, lease, outcome.status, safeCode, Math.min(300, 5 * (2 ** (row.attempts - 1)))]);
  return saved.rowCount > 0;
}

// Dependency injection is for deterministic tests; production never accepts a browser-supplied transport/recipient.
export async function dispatchNotifications(pool, options) {
  const config = dispatchOptions(options);
  const counts = { claimed: 0, sent: 0, retry: 0, failed: 0, cancelled: 0, configurationMissing: false };
  if (configurationMissing(config)) { counts.configurationMissing = true; return counts; }
  const batchLimit = Math.max(1, Math.min(20, Math.floor(Number(config.limit)) || 5));
  const lease = randomUUID();
  const claimed = await claimDueNotifications(pool, config.ids, batchLimit, lease, availableChannels(config));
  counts.claimed = claimed.length;
  for (const row of claimed) {
    let outcome = await deliverNotification(pool, row, config);
    if (outcome.status === 'retry' && row.attempts >= 5) outcome = { status: 'failed', code: 'attempts_exhausted' };
    if (await saveNotificationOutcome(pool, row, lease, outcome)) counts[outcome.status]++;
  }
  return counts;
}

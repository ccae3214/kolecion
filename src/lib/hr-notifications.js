import { randomUUID } from 'node:crypto';
import { migrateOnce } from './migrate-once.js';
import { emailChannelFor, mailConfigured, renderEmail, sendMail } from './hr-mail.js';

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
  // Email 通道（沒綁 LINE 的管理員，例如用 Google 登入的）：channel='email'，收件信箱放 recipient_email；
  // recipient_line_id 仍然必填且與 event_key 一起唯一，email 列存成「email:<信箱>」當作去重的 key。
  await db.query(`ALTER TABLE hr_notification_outbox ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'line'
    CHECK (channel IN ('line','email'))`);
  await db.query('ALTER TABLE hr_notification_outbox ADD COLUMN IF NOT EXISTS recipient_email TEXT');
  await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
  finally { db.release(); }
}

export const notificationAuthority = (env = process.env) => ({
  adminEmails: [env.ADMIN_EMAILS, env.HR_ADMIN_EMAILS].filter(Boolean).join(',').split(',').map(x => x.trim().toLowerCase()).filter(Boolean),
  rootLineIds: (env.HR_ADMIN_LINE_USER_IDS || '').split(',').map(x => x.trim()).filter(Boolean),
});

export function isNotificationAdmin(member, authority) {
  return !!member && (authority.rootLineIds.includes(member.line_user_id)
    || authority.adminEmails.includes(String(member.email || '').trim().toLowerCase())
    || (member.active === true && member.admin_scope === 'system'));
}

export async function enqueueMemberRequest(client, memberId, authority, options = {}) {
  const rows = await client.query(`SELECT id,email,line_user_id,active,admin_scope FROM hr_members
    WHERE line_user_id IS NOT NULL AND line_user_id<>''
      AND ((active=TRUE AND admin_scope='system') OR lower(email)=ANY($1::text[]) OR line_user_id=ANY($2::text[]))`,
  [authority.adminEmails, authority.rootLineIds]);
  const recipients = new Map(authority.rootLineIds.map(line => [line, { kind: 'environment', id: null }]));
  for (const member of rows.rows) {
    if (isNotificationAdmin(member, authority) && !recipients.has(member.line_user_id)) {
      recipients.set(member.line_user_id, { kind: 'member', id: member.id });
    }
  }
  const ids = [];
  for (const [line, recipient] of recipients) {
    const saved = await client.query(`INSERT INTO hr_notification_outbox(event_key,subject_member_id,recipient_member_id,recipient_kind,recipient_line_id,delivery_key)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(event_key,recipient_line_id) DO NOTHING RETURNING id`,
    [`member-request:${memberId}`, memberId, recipient.id, recipient.kind, line, randomUUID()]);
    ids.push(...saved.rows.map(row => row.id));
  }
  if (options.email ?? mailConfigured()) ids.push(...await enqueueEmailRecipients(client, memberId, authority, rows.rows));
  return ids;
}

const REQUESTED_ROLE_LABEL = { worker: '工作者', employer: '雇主', agency: '仲介', training_center: '訓練中心' };

// 新的會員申請：也寫進每位系統管理員（有會員帳號的）的「系統通知」聊天室，和 LINE／email 同時發出。
// 盡力而為：失敗只回傳 0，不影響申請本身。post(memberId, text) 預設寫入真實聊天室。
export async function notifyAdminsOfMemberRequestInChat(db, memberId, authority, post) {
  try {
    const poster = post || (await import('@/lib/hr-chat-notices-db')).postNotice;
    const subject = (await db.query('SELECT display_name,requested_role FROM hr_members WHERE id=$1', [memberId])).rows[0];
    if (!subject) return 0;
    const admins = (await db.query(`SELECT id,email,line_user_id,active,admin_scope FROM hr_members
      WHERE (active=TRUE AND admin_scope='system') OR lower(email)=ANY($1::text[]) OR line_user_id=ANY($2::text[])`,
    [authority.adminEmails, authority.rootLineIds])).rows.filter(member => isNotificationAdmin(member, authority));
    const role = REQUESTED_ROLE_LABEL[subject.requested_role] || subject.requested_role || '會員';
    const text = `有新的會員申請：${subject.display_name || '（未提供名稱）'}（申請身分：${role}）。請到「會員帳號」審核。`;
    let posted = 0;
    for (const admin of admins) {
      try { await poster(admin.id, text); posted += 1; } catch { console.error('hr_member_request_chat_failed'); }
    }
    return posted;
  } catch { console.error('hr_member_request_chat_failed'); return 0; }
}

// 沒綁 LINE 的管理員改寄 email：資料庫裡的系統管理員，以及 ADMIN_EMAILS／HR_ADMIN_EMAILS 設定的信箱
// （同一個信箱的會員已綁 LINE 時，上面已經用 LINE 通知，就不再寄信）。寄信服務沒設定時不排入。
async function enqueueEmailRecipients(client, memberId, authority, lineAdmins) {
  const covered = new Set(lineAdmins.filter(member => isNotificationAdmin(member, authority))
    .map(member => String(member.email || '').trim().toLowerCase()).filter(Boolean));
  const rows = await client.query(`SELECT id,email,line_user_id,active,admin_scope FROM hr_members
    WHERE COALESCE(line_user_id,'')='' AND COALESCE(email,'')<>''
      AND ((active=TRUE AND admin_scope='system') OR lower(email)=ANY($1::text[]))`, [authority.adminEmails]);
  const recipients = new Map();
  for (const member of rows.rows) {
    const email = emailChannelFor(member);
    if (email && !covered.has(email) && isNotificationAdmin(member, authority)) recipients.set(email, { kind: 'member', id: member.id });
  }
  for (const email of authority.adminEmails) {
    if (!covered.has(email) && !recipients.has(email) && emailChannelFor({ email })) recipients.set(email, { kind: 'environment', id: null });
  }
  const ids = [];
  for (const [email, recipient] of recipients) {
    const saved = await client.query(`INSERT INTO hr_notification_outbox(event_key,subject_member_id,recipient_member_id,recipient_kind,recipient_line_id,delivery_key,channel,recipient_email)
      VALUES($1,$2,$3,$4,$5,$6,'email',$7) ON CONFLICT(event_key,recipient_line_id) DO NOTHING RETURNING id`,
    [`member-request:${memberId}`, memberId, recipient.id, recipient.kind, `email:${email}`, randomUUID(), email]);
    ids.push(...saved.rows.map(row => row.id));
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
  return [{ type: 'text', text: `${labels[language] || labels.zh}\n${url.href}` }];
}

// 給沒綁 LINE 的管理員的通知信（只放審核頁連結，不放申請人資料）。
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

export function lineOutcome(status, acceptedRequestId = null) {
  if ((status >= 200 && status < 300) || (status === 409 && acceptedRequestId)) return { status: 'sent', code: null };
  if (status === 429 || status >= 500) return { status: 'retry', code: `line_http_${status}` };
  return { status: 'failed', code: `line_http_${status}` };
}

export async function pushNotification(row, messages, { token, fetchImpl = fetch }) {
  const response = await fetchImpl('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Line-Retry-Key': row.delivery_key },
    body: JSON.stringify({ to: row.recipient_line_id, messages }),
    signal: AbortSignal.timeout(8000),
  });
  return lineOutcome(response.status, response.headers.get('x-line-accepted-request-id'));
}

async function validateDelivery(db, row, authority) {
  const subject = await db.query('SELECT role,active,requested_role FROM hr_members WHERE id=$1', [row.subject_member_id]);
  if (!subject.rows[0]?.active || subject.rows[0].role || !subject.rows[0].requested_role) return false;
  if (row.channel === 'email') return validateEmailRecipient(db, row, authority);
  if (row.recipient_kind === 'environment') return authority.rootLineIds.includes(row.recipient_line_id);
  const target = await db.query('SELECT email,line_user_id,active,admin_scope FROM hr_members WHERE id=$1', [row.recipient_member_id]);
  return target.rows[0]?.line_user_id === row.recipient_line_id && isNotificationAdmin(target.rows[0], authority);
}

async function validateEmailRecipient(db, row, authority) {
  const email = String(row.recipient_email || '').trim().toLowerCase();
  if (!email || row.recipient_line_id !== `email:${email}`) return false;
  if (row.recipient_kind === 'environment') return authority.adminEmails.includes(email);
  const target = await db.query('SELECT email,line_user_id,active,admin_scope FROM hr_members WHERE id=$1', [row.recipient_member_id]);
  return String(target.rows[0]?.email || '').trim().toLowerCase() === email && isNotificationAdmin(target.rows[0], authority);
}

async function recipientLanguage(db, line) {
  const present = await db.query("SELECT to_regclass('public.hr_line_member_settings') AS name");
  if (!present.rows[0]?.name) return 'zh';
  const result = await db.query('SELECT preferred_language FROM hr_line_member_settings WHERE line_user_id=$1', [line]);
  return result.rows[0]?.preferred_language || 'zh';
}

// 預設值只在沒有提供（undefined）時套用，與原本的參數預設值行為一致。
function dispatchOptions(options = {}) {
  const or = (value, fallback) => (value === undefined ? fallback() : value);
  return {
    authority: or(options.authority, () => notificationAuthority()),
    baseUrl: or(options.baseUrl, () => process.env.APP_ORIGIN || process.env.NEXTAUTH_URL),
    token: or(options.token, () => process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN),
    send: or(options.send, () => null),
    sendEmail: or(options.sendEmail, () => null),
    mailEnabled: or(options.mailEnabled, () => mailConfigured()),
    ids: or(options.ids, () => null),
    limit: or(options.limit, () => 5),
  };
}

// 這次可以送的通道：LINE（有 token 或測試用 send）、email（寄信服務有設定或測試用 sendEmail）。
function availableChannels({ token, send, sendEmail, mailEnabled }) {
  return [...((token || send) ? ['line'] : []), ...((sendEmail || mailEnabled) ? ['email'] : [])];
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
async function deliverNotification(pool, row, { authority, baseUrl, token, send, sendEmail }) {
  try {
    if (!(await validateDelivery(pool, row, authority))) return { status: 'cancelled', code: 'recipient_or_request_changed' };
    if (row.channel === 'email') {
      const mail = renderRequestEmail(baseUrl, row.subject_member_id, 'zh');
      const outcome = sendEmail ? await sendEmail(row, mail) : await sendMail({ to: row.recipient_email, ...mail, idempotencyKey: row.delivery_key });
      return TRANSPORT_STATUSES.includes(outcome?.status) ? outcome : { status: 'failed', code: 'invalid_transport_result' };
    }
    const messages = renderRequestNotification(baseUrl, row.subject_member_id, await recipientLanguage(pool, row.recipient_line_id));
    const outcome = send ? await send(row, messages) : await pushNotification(row, messages, { token });
    return TRANSPORT_STATUSES.includes(outcome?.status) ? outcome : { status: 'failed', code: 'invalid_transport_result' };
  } catch { return { status: 'retry', code: 'transport_or_store_error' }; }
}

// Only fixed safe codes are persisted; never serialize provider exceptions or message payloads.
const SAFE_CODE = /^(line_http_\d{3}|email_http_\d{3}|smtp_\d{3}|smtp_auth_failed|email_transport_error|email_not_configured|email_invalid_recipient|recipient_or_request_changed|transport_or_store_error|attempts_exhausted|invalid_transport_result)$/;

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

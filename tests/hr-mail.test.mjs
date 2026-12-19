import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emailChannelFor, emailOutcome, isDeliverableEmail, mailConfigured, mailSettings, maskEmail, renderEmail, sendMail, siteUrl, textToEmail,
} from '../src/lib/hr-mail.js';
import { notifyAfterDocumentReview, notifyAccountStatusChange, notifyMemberApproved } from '../src/lib/hr-member-notices.js';
import { welcomeAfterFirstLogin } from '../src/lib/hr-first-login.js';
import { dispatchNotifications, enqueueMemberRequest, notificationAuthority, renderRequestEmail } from '../src/lib/hr-notifications.js';
import { buildCallNotice, dispatchCallNotifications, dispatchChatNotifications, emailModeFrom } from '../src/lib/hr-call-notify-core.js';
import { buildScheduleItems, inReminderWindow, scheduleMessage, scheduleModeFrom } from '../src/lib/hr-schedule-reminders.js';
import { sendTodayScheduleReminders } from '../src/lib/hr-schedule-reminders-store.js';

const RESEND = { RESEND_API_KEY: 're_test_only_not_real', MAIL_FROM: 'Kolecion <noreply@example.invalid>' };

// ---------------------------------------------------------------- 設定與寄送
test('mail：沒設定 RESEND_API_KEY 或 MAIL_FROM 時不寄信（網站照常）；log／off 模式', () => {
  assert.equal(mailConfigured({}), false);
  assert.equal(mailConfigured({ RESEND_API_KEY: 're_x' }), false, '少了寄件人');
  assert.equal(mailConfigured({ MAIL_FROM: 'a@example.invalid' }), false, '少了 API key');
  assert.equal(mailSettings(RESEND).transport, 'resend');
  assert.equal(mailSettings({ ...RESEND, MAIL_TRANSPORT: 'off' }).transport, 'off');
  assert.equal(mailSettings({ MAIL_TRANSPORT: 'log' }).transport, 'log', 'log 模式不需要金鑰');
  assert.equal(mailSettings({ ...RESEND, MAIL_REPLY_TO: 'not an email' }).replyTo, '', '回覆地址格式不對就不用');
});

test('mail：email 格式與通道（綁 LINE 不影響 email 備援）', () => {
  for (const ok of ['a@example.invalid', 'first.last+tag@sub.example.invalid']) assert.equal(isDeliverableEmail(ok), true, ok);
  for (const bad of ['', 'a', 'a@b', 'a b@example.invalid', 'a@example.invalid\nBcc: x@example.invalid', '<a@example.invalid>']) assert.equal(isDeliverableEmail(bad), false, bad);
  assert.equal(emailChannelFor({ email: ' A@Example.invalid ', line_user_id: null }), 'a@example.invalid');
  assert.equal(emailChannelFor({ email: 'a@example.invalid', line_user_id: 'U123' }), 'a@example.invalid', '通知改走 APP，email 是備援');
  assert.equal(emailChannelFor({ email: '', line_user_id: '' }), null);
  assert.equal(maskEmail('maria@example.invalid'), 'm***@example.invalid');
});

test('mail：Resend 的請求格式、Idempotency-Key、HTTP 結果對應', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => { calls.push({ url, options }); return { status: 200 }; };
  const outcome = await sendMail({ to: 'a@example.invalid', subject: 'Hi\r\nBcc: x', text: 't', html: '<p>h</p>', idempotencyKey: 'k-1' },
    { env: { ...RESEND, MAIL_REPLY_TO: 'help@example.invalid' }, fetchImpl });
  assert.deepEqual(outcome, { status: 'sent', code: null });
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer re_test_only_not_real');
  assert.equal(calls[0].options.headers['Idempotency-Key'], 'k-1');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.to, ['a@example.invalid']);
  assert.equal(body.from, 'Kolecion <noreply@example.invalid>');
  assert.equal(body.subject, 'Hi Bcc: x', '主旨不能換行');
  assert.equal(body.reply_to, 'help@example.invalid');
  for (const [status, expected] of [[202, 'sent'], [429, 'retry'], [500, 'retry'], [401, 'failed'], [422, 'failed']]) assert.equal(emailOutcome(status).status, expected);
  assert.deepEqual(await sendMail({ to: 'a@example.invalid', subject: 's' }, { env: RESEND, fetchImpl: async () => { throw new Error('offline'); } }), { status: 'retry', code: 'email_transport_error' });
  assert.equal((await sendMail({ to: 'a@example.invalid', subject: 's' }, { env: {}, fetchImpl })).code, 'email_not_configured');
  assert.equal((await sendMail({ to: 'nope', subject: 's' }, { env: RESEND, fetchImpl })).code, 'email_invalid_recipient');
  assert.equal(calls.length, 1, '沒設定或收件人不對時不會連線');
});

test('mail：log 模式只記收件人（遮蔽）與主旨，不真的寄', async () => {
  const lines = [];
  const outcome = await sendMail({ to: 'maria@example.invalid', subject: '主旨', text: '秘密內文' },
    { env: { MAIL_TRANSPORT: 'log' }, fetchImpl: () => { throw new Error('must not fetch'); }, log: line => lines.push(line) });
  assert.equal(outcome.status, 'sent');
  assert.deepEqual(JSON.parse(lines[0]), { event: 'hr_mail_log', to: 'm***@example.invalid', subject: '主旨' });
  assert.doesNotMatch(lines[0], /秘密內文|maria@/);
});

test('範本：HTML 跳脫、網址變連結、按鈕只接受 http(s)、中英文頁尾', () => {
  const mail = renderEmail({ lang: 'zh', subject: '<b>標題</b>', body: '第一行 <script>\n請看 https://example.invalid/hr?a=1&b=2', actionUrl: 'https://example.invalid/hr' });
  assert.equal(mail.subject, '<b>標題</b>');
  assert.match(mail.html, /&lt;b&gt;標題&lt;\/b&gt;/);
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /<a href="https:\/\/example\.invalid\/hr\?a=1&amp;b=2"/);
  assert.match(mail.html, /開啟 Kolecion/);
  assert.match(mail.text, /請勿直接回覆/);
  assert.match(mail.html, /lang="zh-Hant"/);
  const en = renderEmail({ lang: 'en', subject: 'Hi', body: 'x', actionUrl: 'javascript:alert(1)' });
  assert.doesNotMatch(en.html, /javascript:/);
  assert.match(en.text, /Please do not reply/);
  assert.match(renderEmail({ lang: 'tl', subject: 'x' }).text, /Huwag sagutin/);
  const withCredentials = renderEmail({ lang: 'en', subject: 'x', actionUrl: 'https://user:pw@example.invalid/' });
  assert.doesNotMatch(withCredentials.html, /user:pw/);
});

test('範本：LINE 文字轉信件，第一行當主旨；只有一行的長句子用通用主旨', () => {
  const multi = textToEmail('📄 文件審核結果\n護照：需要修正', { lang: 'zh' });
  assert.equal(multi.subject, '📄 文件審核結果');
  assert.match(multi.text, /護照：需要修正/);
  const long = textToEmail('⚠️ Your account has been disabled by an administrator and cannot be used for now. Contact your agency.', { lang: 'en' });
  assert.equal(long.subject, 'Kolecion notification');
  assert.match(long.text, /has been disabled/);
  assert.equal(textToEmail('   \n  '), null);
  assert.equal(siteUrl({ APP_ORIGIN: 'http://localhost:8080' }), 'https://kolecion.cc/hr', '本機網址不放進信裡');
  assert.equal(siteUrl({ APP_ORIGIN: 'https://staging.example.invalid' }, '/hr/chat'), 'https://staging.example.invalid/hr/chat');
});

// ---------------------------------------------------------------- 會員與文件通知
function noticeDeps(handlers) {
  const pushed = [];
  const mailed = [];
  const run = async (sql, params = []) => {
    if (/hr_line_member_settings/.test(sql)) return [];
    for (const [pattern, reply] of handlers) if (pattern.test(sql)) return typeof reply === 'function' ? reply(params) : reply;
    return [];
  };
  const registry = new Map();
  const run2 = async (sql, params = []) => { const rows = await run(sql, params); for (const row of rows || []) if (row?.id) registry.set(row.id, row); return rows; };
  return {
    pushed, mailed,
    deps: { run: run2,
      inbox: { create: async (memberId, kind, payload) => { pushed.push({ to: registry.get(memberId)?.line_user_id || `member:${memberId}`, kind, payload }); return 1; } },
      webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
      mail: async (to, text, language) => { mailed.push({ to, text, language }); } },
  };
}

test('文件審核：工作者與仲介都進收件匣；沒收到推播時 email 備援；同一個信箱只寄一次', async () => {
  const docs = [{ name: '護照', status: 'approved', required: true }, { name: '體檢', status: 'returned', review_reason: '照片模糊', required: true }];
  const { deps, pushed, mailed } = noticeDeps([
    [/FROM hr_workers WHERE id/, [{ id: 7, name: 'Maria', agency_id: 3 }]],
    [/FROM hr_worker_documents/, docs],
    [/WHERE worker_id=\$1/, [{ id: 71, line_user_id: null, role: 'worker', email: 'Maria@Example.invalid' }, { id: 71, line_user_id: '', role: 'worker', email: 'maria@example.invalid' }]],
    [/role='agency' AND agency_id/, [{ id: 72, line_user_id: 'L-agency', role: 'agency', email: 'agency@example.invalid' }]],
  ]);
  const sent = await notifyAfterDocumentReview({ workerId: 7, docsComplete: false, gateOpened: true }, deps);
  assert.equal(sent, 2);
  assert.deepEqual(pushed.map(item => item.to), ['member:71', 'L-agency'], '兩人都寫入收件匣（不再推 LINE）');
  assert.equal(mailed.length, 2, '沒收到推播的人各寄一封 email 備援，同信箱不重複');
  assert.equal(mailed[0].to, 'maria@example.invalid');
  assert.equal(mailed[0].language, 'en', '工作者用英文');
  assert.match(mailed[0].text, /^📄 Document review result: 1\/2 approved/);
  assert.match(mailed[0].text, /照片模糊/);
});

test('文件審核：寄信服務沒設定（沒有 mail）時仍寫入收件匣，不會出錯', async () => {
  const { deps, pushed } = noticeDeps([
    [/FROM hr_workers WHERE id/, [{ id: 7, name: 'Maria', agency_id: null }]],
    [/FROM hr_worker_documents/, [{ name: '護照', status: 'approved', required: true }]],
    [/WHERE worker_id=\$1/, [{ id: 71, line_user_id: null, role: 'worker', email: 'maria@example.invalid' }]],
  ]);
  delete deps.mail;
  assert.equal(await notifyAfterDocumentReview({ workerId: 7 }, deps), 1);
  assert.equal(pushed.length, 1);
});

test('帳號停用與核准：只有 email 的會員也會收到（中文）', async () => {
  const { deps, mailed } = noticeDeps([]);
  assert.equal(await notifyAccountStatusChange({ lineUserId: null, email: 'boss@example.invalid', role: 'employer', wasActive: true, nowActive: false }, deps), 1);
  assert.match(mailed[0].text, /帳號已被管理員停用/);
  assert.equal(mailed[0].language, 'zh');
  assert.equal(await notifyAccountStatusChange({ lineUserId: null, email: null, role: 'employer', wasActive: true, nowActive: false }, deps), 0);
  assert.equal(await notifyMemberApproved({ email: 'agent@example.invalid', role: 'agency', agencyType: 'philippines', agencyName: 'Manila Co' }, deps), 1);
  assert.match(mailed[1].text, /^🎉 恭喜你，會員申請已核准！\n申請類型：菲律賓仲介｜所屬仲介：Manila Co/);
  assert.doesNotMatch(mailed[1].text, /LINE|我的身分/, '信裡不提 LINE 指令');
  assert.equal(await notifyMemberApproved({ email: 'w@example.invalid', role: 'worker' }, deps), 1);
  assert.match(mailed[2].text, /^🎉 Congratulations!/, '工作者用英文');
});

test('第一次登入：歡迎通知進收件匣，沒收到推播時 email 備援（不再推 LINE）', async () => {
  const mailed = [];
  const inboxRows = [];
  const run = async sql => (/UPDATE hr_members SET welcomed_at/.test(sql)
    ? [{ id: 1, role: 'employer', line_user_id: null, email: 'boss@example.invalid' }, { id: 2, role: 'worker', line_user_id: 'U2', email: null }]
    : []);
  const sent = await welcomeAfterFirstLogin({ email: 'boss@example.invalid' }, {
    run,
    inbox: { create: async (memberId, kind, payload) => { inboxRows.push({ memberId, kind, payload }); return 1; } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async (to, text, language) => { mailed.push({ to, text, language }); },
  });
  assert.equal(sent, 2);
  assert.deepEqual(inboxRows.map(row => row.memberId), [1, 2], '兩人都寫入收件匣');
  assert.equal(mailed.length, 1, '只有有 email 且沒收到推播的人收到備援信');
  assert.equal(mailed[0].to, 'boss@example.invalid');
  assert.match(mailed[0].text, /^🎉 歡迎使用 Kolecion！/);
  assert.match(mailed[0].text, /會員類型：雇主/);
  assert.doesNotMatch(mailed[0].text, /LINE/);
});

// ---------------------------------------------------------------- 新會員申請通知管理員（outbox）
const result = rows => ({ rows, rowCount: rows.length });
function fakePool(handlers) {
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql, params });
    for (const [pattern, reply] of handlers) if (pattern.test(sql)) return typeof reply === 'function' ? reply(params, sql) : reply;
    return result([]);
  };
  return { calls, query, connect: async () => ({ query, release: () => {} }) };
}
const authority = notificationAuthority({ HR_ADMIN_EMAILS: 'boss@example.invalid,linked@example.invalid,env-only@example.invalid', HR_ADMIN_LINE_USER_IDS: 'root-line' });

test('enqueue：管理員排入 web（收件匣＋推播）；不在會員表的環境 email 排入 email 列；寄信沒設定時不排 email', async () => {
  let nextId = 1;
  const pool = fakePool([
    [/FROM hr_members/, result([
      { id: 5, email: 'linked@example.invalid', line_user_id: 'L5', active: true, admin_scope: 'none' },
      { id: 6, email: 'Boss@Example.invalid', line_user_id: null, active: true, admin_scope: 'none' },
      { id: 7, email: 'db-admin@example.invalid', line_user_id: null, active: true, admin_scope: 'system' },
    ])],
    [/INSERT INTO hr_notification_outbox/, () => result([{ id: nextId++ }])],
  ]);
  const ids = await enqueueMemberRequest(pool, 9, authority, { email: true });
  const inserts = pool.calls.filter(call => /INSERT INTO hr_notification_outbox/.test(call.sql)).map(call => call.params);
  assert.deepEqual(inserts.map(params => [params[2], params[3], params[4], params[6], params[7]]), [
    [5, 'member', 'web:5', 'web', null],
    [6, 'member', 'web:6', 'web', null],
    [7, 'member', 'web:7', 'web', null],
    [null, 'environment', 'admin:root-line', 'web', null],
    [null, 'environment', 'email:env-only@example.invalid', 'email', 'env-only@example.invalid'],
  ]);
  assert.equal(ids.length, 5);

  const off = fakePool([[/INSERT INTO hr_notification_outbox/, () => result([{ id: 1 }])]]);
  await enqueueMemberRequest(off, 9, authority, { email: false });
  assert.equal(off.calls.filter(call => /INSERT INTO hr_notification_outbox/.test(call.sql) && call.params[6] === 'email').length, 0);
});

test('dispatch：email 列照常送出並重新確認收件人；web 列一律可領取', async () => {
  const rows = [
    { id: 1, attempts: 1, subject_member_id: 10, channel: 'email', recipient_kind: 'environment', recipient_email: 'env-only@example.invalid', recipient_line_id: 'email:env-only@example.invalid', delivery_key: 'k1' },
    { id: 2, attempts: 1, subject_member_id: 10, channel: 'email', recipient_kind: 'environment', recipient_email: 'removed@example.invalid', recipient_line_id: 'email:removed@example.invalid', delivery_key: 'k2' },
    { id: 3, attempts: 1, subject_member_id: 10, channel: 'email', recipient_kind: 'member', recipient_member_id: 6, recipient_email: 'boss@example.invalid', recipient_line_id: 'email:boss@example.invalid', delivery_key: 'k3' },
  ];
  const pool = fakePool([
    [/WITH due AS/, result(rows)],
    [/SELECT role,active,requested_role FROM hr_members/, result([{ role: null, active: true, requested_role: 'worker' }])],
    [/SELECT email,line_user_id,active,admin_scope FROM hr_members/, result([{ email: 'Boss@Example.invalid', line_user_id: null, active: true, admin_scope: 'none' }])],
    [/SET status=\$3/, params => result([{ id: params[0] }])],
  ]);
  const mailed = [];
  const counts = await dispatchNotifications(pool, {
    authority, baseUrl: 'https://example.invalid', mailEnabled: false,
    sendEmail: async (row, mail) => { mailed.push([row.recipient_email, mail]); return { status: 'sent' }; },
  });
  assert.deepEqual(counts, { claimed: 3, sent: 2, retry: 0, failed: 0, cancelled: 1, configurationMissing: false });
  assert.deepEqual(mailed.map(([to]) => to), ['env-only@example.invalid', 'boss@example.invalid']);
  assert.equal(mailed[0][1].subject, '有新的會員申請等待審核');
  assert.match(mailed[0][1].html, /https:\/\/example\.invalid\/hr\?memberRequest=10/);
  assert.deepEqual(pool.calls.find(call => /WITH due AS/.test(call.sql)).params[4], ['web', 'email']);
  const none = await dispatchNotifications(fakePool([]), { authority, baseUrl: 'https://example.invalid', mailEnabled: false });
  assert.equal(none.configurationMissing, false, 'web 通道（收件匣）不需要額外設定');
});

test('管理員通知信：只放審核連結、不放申請人資料；網址帶帳密時拒絕', () => {
  const mail = renderRequestEmail('https://example.invalid', 42, 'en');
  assert.equal(mail.subject, 'A new membership request needs review');
  assert.match(mail.text, /https:\/\/example\.invalid\/hr\?memberRequest=42/);
  assert.throws(() => renderRequestEmail('https://user:pw@example.invalid', 1));
});

// ---------------------------------------------------------------- 未接來電
function callDeps({ subs = {}, emails = {}, allow = () => true } = {}) {
  const log = { push: [], email: [] };
  return {
    log,
    deps: {
      subscriptionsFor: async keys => new Map(keys.filter(key => subs[key]).map(key => [key, subs[key]])),
      emailTargetsFor: async keys => new Map(keys.filter(key => emails[key]).map(key => [key, emails[key]])),
      sendPush: async sub => { log.push.push(sub.endpoint); },
      removeSubscription: async () => {},
      sendEmail: async (to, notice, language) => { log.email.push({ to, notice, language }); },
      emailAllowed: allow,
    },
  };
}
const call = { from: 'Alice', title: 'Room', video: true, roomId: 5, callId: 'c' };

test('未接來電：沒網頁推播的人寄 email；有推播送到就不寄；off 不寄', async () => {
  const { log, deps } = callDeps({ subs: { 'member:2': [{ endpoint: 'https://fcm.googleapis.com/x', lang: 'zh' }] }, emails: { 'member:1': { email: 'a@example.invalid', language: 'en' }, 'member:2': { email: 'b@example.invalid', language: 'zh' } } });
  const counts = await dispatchCallNotifications({ keys: ['member:1', 'member:2'], call, deps, emailMode: 'fallback', origin: 'https://example.invalid' });
  assert.equal(counts.email, 1);
  assert.equal(counts.push, 1);
  assert.deepEqual(log.email.map(item => item.to), ['a@example.invalid']);
  assert.equal(log.email[0].notice.subject, '📞 Missed call from Alice');
  assert.match(log.email[0].notice.body, /video call · Room/);
  assert.match(log.email[0].notice.body, /https:\/\/example\.invalid\//);
  const off = callDeps({ emails: { 'member:1': { email: 'a@example.invalid', language: 'zh' } } });
  assert.equal((await dispatchCallNotifications({ keys: ['member:1'], call, deps: off.deps, emailMode: 'off', origin: 'https://example.invalid' })).email, 0);
  const limited = callDeps({ emails: { 'member:1': { email: 'a@example.invalid', language: 'zh' } }, allow: () => false });
  assert.equal((await dispatchCallNotifications({ keys: ['member:1'], call, deps: limited.deps, emailMode: 'fallback', origin: 'https://example.invalid' })).email, 0, '冷卻時間內不重複寄');
});

test('未接來電：中文信件文字；聊天訊息不寄 email；HR_CALL_EMAIL_NOTIFY', async () => {
  const zh = buildCallNotice({ lang: 'zh', from: 'Alice', title: 'Room', video: false, roomId: 5, origin: 'https://example.invalid' }).email;
  assert.equal(zh.subject, '📞 未接來電：Alice');
  assert.match(zh.body, /^Alice剛才打語音通話給你（Room），當時你不在線上。/);
  const { log, deps } = callDeps({ emails: { 'member:1': { email: 'a@example.invalid', language: 'zh' } } });
  const counts = await dispatchChatNotifications({ keys: ['member:1'], call: { from: 'Bob', title: 'Room', body: 'hi', roomId: 5 }, deps, emailMode: 'fallback', origin: 'https://example.invalid' });
  assert.equal(counts.email, 0);
  assert.deepEqual(log.email, []);
  assert.equal(emailModeFrom({}), 'fallback');
  assert.equal(emailModeFrom({ HR_CALL_EMAIL_NOTIFY: 'OFF' }), 'off');
});

// ---------------------------------------------------------------- 行程提醒
test('行程提醒：今天的體檢、PDOS、OWWA、訓練班開課與考試；同一項只出現一次', () => {
  const items = buildScheduleItems({
    steps: [{ worker_id: 1, step_key: 'medical' }, { worker_id: 1, step_key: 'medical' }, { worker_id: 2, step_key: 'owwa' }, { worker_id: 3, step_key: 'other' }],
    classes: [
      { worker_id: 4, class_id: 9, class_name: '看護班', exam_location: '', start_on: '2026-12-01', exam_on: null },
      { worker_id: 5, class_id: 9, class_name: '看護班', exam_location: '台北考場', start_on: '2026-10-01', exam_on: '2026-12-01' },
    ],
  }, '2026-12-01');
  assert.deepEqual(items.map(item => [item.workerId, item.kind, item.ref]), [[1, 'medical', ''], [2, 'owwa', ''], [4, 'training_start', 'class:9'], [5, 'training_exam', 'class:9']]);
  assert.equal(scheduleMessage('zh', items[0]), '🩺 今天要去體檢\n今天（2026-12-01）是你的體檢日，請記得準時前往，並帶好需要的證件。');
  assert.match(scheduleMessage('en', items[3]), /^📝 Exam today\nYour training class "看護班" has its exam today \(2026-12-01\) at 台北考場\./);
  assert.match(scheduleMessage('tl', items[2]), /^🎓 Magsisimula ngayong araw/);
  assert.equal(scheduleMessage('zh', { kind: 'unknown' }), '');
  assert.equal(scheduleModeFrom({}), 'email');
  assert.equal(scheduleModeFrom({ HR_SCHEDULE_REMINDERS: 'all' }), 'all');
  assert.equal(scheduleModeFrom({ HR_SCHEDULE_REMINDERS: 'off' }), 'off');
  assert.equal(inReminderWindow(new Date('2026-12-01T00:30:00Z')), true, '台北 8:30');
  assert.equal(inReminderWindow(new Date('2026-11-30T21:00:00Z')), false, '台北 5:00 太早');
  assert.equal(inReminderWindow(new Date('2026-12-01T13:00:00Z')), false, '台北 21:00 太晚');
});

function scheduleRun({ claimed = () => true } = {}) {
  const calls = [];
  const run = async (sql, params = []) => {
    calls.push({ sql, params });
    if (/FROM latest l/.test(sql)) return [{ worker_id: 1, step_key: 'medical' }];
    if (/FROM hr_tc_enrollments/.test(sql)) return [{ worker_id: 2, class_id: 3, class_name: 'A1', exam_location: '', start_on: '2026-12-01', exam_on: null }];
    if (/INSERT INTO hr_schedule_reminder_log/.test(sql)) return claimed(params) ? [{ worker_id: params[0] }] : [];
    if (/FROM hr_members/.test(sql)) return params[0] === 1
      ? [{ id: 11, line_user_id: null, email: 'w1@example.invalid', role: 'worker' }]
      : [{ id: 12, line_user_id: 'U2', email: null, role: 'worker' }];
    return [];
  };
  return { run, calls };
}
const MORNING = new Date('2026-12-01T01:00:00Z'); // 台北 9:00

test('行程提醒寄送：收件匣＋網頁推播，沒收到推播時 email 備援；已寄過的不重寄；off／時間窗外不寄', async () => {
  const mailed = [];
  const inboxRows = [];
  const deps = {
    mail: async (to, text, language) => { mailed.push({ to, text, language }); },
    inbox: { create: async (memberId, kind, payload) => { inboxRows.push({ memberId, kind, payload }); return 1; } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
  };
  const first = scheduleRun();
  assert.deepEqual(await sendTodayScheduleReminders({ run: first.run, ...deps, env: {}, now: MORNING }), { sent: 2 });
  assert.deepEqual(inboxRows.map(row => row.memberId), [11, 12], '兩人都寫入收件匣（不再推 LINE）');
  assert.deepEqual(mailed.map(item => [item.to, item.language]), [['w1@example.invalid', 'en']], '有 email 且沒收到推播才寄備援');
  assert.match(mailed[0].text, /^🩺 Medical exam today/);
  assert.equal(first.calls.filter(call => /DELETE FROM hr_schedule_reminder_log/.test(call.sql)).length, 0);

  const done = scheduleRun({ claimed: () => false });
  const before = mailed.length;
  assert.deepEqual(await sendTodayScheduleReminders({ run: done.run, ...deps, env: {}, now: MORNING }), { sent: 0 });
  assert.equal(mailed.length, before, '今天已寄過');

  assert.equal((await sendTodayScheduleReminders({ run: first.run, ...deps, env: { HR_SCHEDULE_REMINDERS: 'off' }, now: MORNING })).skipped, 'off');
  assert.equal((await sendTodayScheduleReminders({ run: first.run, ...deps, env: {}, now: new Date('2026-11-30T20:00:00Z') })).skipped, 'outside_window');
});

test('未接來電收件人：有 email 的會員都可寄備援信（不再看 LINE 綁定）', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/lib/hr-call-notify-store.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function emailTargetsFor'), source.indexOf('function sendCallEmail'));
  assert.doesNotMatch(body, /line_user_id/);
});

// ---------------------------------------------------------------- SMTP 通道
const SMTP = { SMTP_HOST: 'smtp.example.invalid', SMTP_USER: 'sender@example.invalid', SMTP_PASS: 'test-only', MAIL_FROM: 'Kolecion <noreply@example.invalid>' };

test('SMTP 設定：auto 優先 Resend、只有 SMTP 就用 SMTP；可用 MAIL_TRANSPORT 指定；port 與 TLS 判斷', async () => {
  const { mailSettings: settingsOf } = await import('../src/lib/hr-mail.js');
  assert.equal(settingsOf({ ...RESEND, ...SMTP }).transport, 'resend', '兩種都有時預設用 Resend');
  assert.equal(settingsOf({ ...RESEND, ...SMTP, MAIL_TRANSPORT: 'smtp' }).transport, 'smtp');
  assert.equal(settingsOf({ ...SMTP, MAIL_TRANSPORT: 'resend' }).transport, 'off', '指定 Resend 卻沒有金鑰');
  assert.equal(settingsOf({ ...SMTP, MAIL_FROM: '' }).transport, 'off', '少了寄件人');
  const plain = settingsOf(SMTP);
  assert.deepEqual([plain.transport, plain.port, plain.secure, plain.requireTLS], ['smtp', 587, false, true], '預設 587、一定要 TLS');
  const gmail = settingsOf({ ...SMTP, SMTP_PORT: '465' });
  assert.deepEqual([gmail.secure, gmail.requireTLS], [true, false], '465 一開始就用 TLS');
  assert.equal(settingsOf({ ...SMTP, SMTP_PORT: 'abc' }).port, 587);
  assert.equal(settingsOf({ ...SMTP, SMTP_REQUIRE_TLS: 'false' }).requireTLS, false);
  assert.equal(settingsOf({ ...SMTP, SMTP_PORT: '2525', SMTP_SECURE: 'true' }).secure, true);
});

test('SMTP 寄送：帳密與寄件資料、固定 Message-ID；錯誤對應成重試或失敗', async () => {
  const { sendMail: send, smtpOutcome, messageIdFor } = await import('../src/lib/hr-mail.js');
  const seen = [];
  const createTransport = options => ({ sendMail: async mail => { seen.push({ options, mail }); } });
  const outcome = await send({ to: 'a@example.invalid', subject: 's', text: 't', html: '<p>h</p>', idempotencyKey: 'f8b133be-283f' },
    { env: { ...SMTP, SMTP_PORT: '465', MAIL_REPLY_TO: 'help@example.invalid' }, createTransport, fetchImpl: () => { throw new Error('must not use Resend'); } });
  assert.deepEqual(outcome, { status: 'sent', code: null });
  assert.deepEqual([seen[0].options.host, seen[0].options.port, seen[0].options.secure], ['smtp.example.invalid', 465, true]);
  assert.deepEqual(seen[0].options.auth, { user: 'sender@example.invalid', pass: 'test-only' });
  assert.deepEqual([seen[0].mail.from, seen[0].mail.to, seen[0].mail.replyTo, seen[0].mail.messageId],
    ['Kolecion <noreply@example.invalid>', 'a@example.invalid', 'help@example.invalid', '<f8b133be-283f@example.invalid>']);
  const noAuth = [];
  await send({ to: 'a@example.invalid', subject: 's' }, { env: { ...SMTP, SMTP_USER: '' }, createTransport: options => ({ sendMail: async () => { noAuth.push(options); } }) });
  assert.equal(noAuth[0].auth, undefined, '不需要登入的轉寄主機不送帳密');
  for (const [error, expected] of [
    [{ code: 'EAUTH', responseCode: 535 }, { status: 'failed', code: 'smtp_auth_failed' }],
    [{ responseCode: 451 }, { status: 'retry', code: 'smtp_451' }],
    [{ responseCode: 550 }, { status: 'failed', code: 'smtp_550' }],
    [{ code: 'ECONNECTION' }, { status: 'retry', code: 'email_transport_error' }],
  ]) assert.deepEqual(smtpOutcome(error), expected);
  const failing = await send({ to: 'a@example.invalid', subject: 's' }, { env: SMTP, createTransport: () => ({ sendMail: async () => { throw Object.assign(new Error('x'), { responseCode: 550 }); } }) });
  assert.deepEqual(failing, { status: 'failed', code: 'smtp_550' });
  assert.equal(messageIdFor('a b/c', 'noreply@kolecion.cc'), '<abc@kolecion.cc>');
  assert.equal(messageIdFor(null, 'x'), undefined);
});

test('SMTP 實際連線：用 nodemailer 寄到本機的簡易 SMTP 伺服器', async () => {
  const net = await import('node:net');
  const { sendMail: send, renderEmail: render } = await import('../src/lib/hr-mail.js');
  const received = { commands: [], data: '' };
  const server = net.createServer(socket => {
    let buffer = '';
    let inData = false;
    socket.write('220 test ESMTP\r\n');
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') { inData = false; socket.write('250 queued\r\n'); } else received.data += `${line}\n`;
          continue;
        }
        received.commands.push(line.split(' ')[0].toUpperCase());
        if (/^(EHLO|HELO)/i.test(line)) socket.write('250 test\r\n');
        else if (/^DATA/i.test(line)) { inData = true; socket.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) { socket.end('221 bye\r\n'); } else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(server.address().port), SMTP_REQUIRE_TLS: 'false', MAIL_FROM: 'Kolecion <noreply@example.invalid>' };
  try {
    const outcome = await send({ to: 'maria@example.invalid', ...render({ lang: 'zh', subject: '🩺 今天要去體檢', body: '今天是你的體檢日。' }), idempotencyKey: 'delivery-1' }, { env });
    assert.deepEqual(outcome, { status: 'sent', code: null });
  } finally { server.close(); }
  assert.ok(received.commands.includes('MAIL') && received.commands.includes('RCPT') && received.commands.includes('DATA'));
  assert.match(received.data, /^To: maria@example\.invalid$/m);
  assert.match(received.data, /^Message-ID: <delivery-1@example\.invalid>$/m);
  assert.match(received.data, /^Subject: =\?UTF-8\?/m, '中文主旨有正確編碼');
  assert.match(received.data, /multipart\/alternative/, '同時有純文字與 HTML');
});

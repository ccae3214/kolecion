// 啟動設定檢查與摘要（盲點 16）：以前緊急開關（HR_STARTUP_MIGRATIONS 等）不在
// docker-compose environment 裡，正式環境按不到；多數密鑰預設空字串，缺了就靜默
// 停用功能，ADMIN_EMAILS 還預設 admin@example.com。現在 server.js 啟動時先印設定
// 摘要（只印有沒有設定，絕不印密鑰值），關鍵項缺失就拒絕啟動，讓失敗現形。
//
// 拒絕啟動只限「沒有它系統根本不能安全運作、且正式環境必然已設定」的項目，
// 避免誤殺既有設定；其餘缺失一律警告不擋（選配功能、DB 內的 system_admin 等）。
// 緊急逃生：HR_CONFIG_STRICT=off 把拒啟降級為大聲警告（DATABASE_URL 除外，
// 沒有資料庫連線字串本來就無法啟動，維持既有行為）。

export const PLACEHOLDER_ADMIN_EMAIL = 'admin@example.com';

// 緊急／背景工作開關與合法值。值打錯（例如 OFF 大寫）程式會當成開啟，
// 摘要裡要警告，免得止血時以為關了其實沒關。
export const HR_SWITCHES = {
  HR_STARTUP_MIGRATIONS: ['on', 'off'],
  HR_EXPIRY_REMINDERS: ['on', 'off'],
  HR_TRAINING_STATUS_JOB: ['on', 'off'],
  HR_NOTIFICATION_OUTBOX_JOB: ['on', 'off'],
  HR_DOCUMENT_PRECHECK: ['on', 'off'],
  HR_DATA_RETENTION: ['on', 'off'],
  HR_RETENTION_DRY_RUN: ['0', '1'],
  HR_NOTIFY_DOCUMENT_ROUND: ['0', '1'],
  HR_NOTIFICATION_WORKER_ENABLED: ['0', '1'],
  HR_SCHEDULE_REMINDERS: ['email', 'all', 'off'],
  HR_CALL_EMAIL_NOTIFY: ['fallback', 'off'],
  HR_CONFIG_STRICT: ['on', 'off'],
};

const isSet = (env, name) => typeof env[name] === 'string' && env[name].trim() !== '';

// 管理員信箱清單（ADMIN_EMAILS＋HR_ADMIN_EMAILS）。placeholder 一律剔除：
// 它是舊 compose 預設值，不是真人帳號，留著等於留一個人人知道的管理員身分。
export function adminEmailsFromEnv(env = process.env) {
  return [env.ADMIN_EMAILS, env.HR_ADMIN_EMAILS]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(email => email && email !== PLACEHOLDER_ADMIN_EMAIL);
}

function documentKeyValid(env) {
  // 與 hr-file-crypto.documentKey 相同口徑：Base64 解出剛好 32 bytes。
  return Buffer.from(env.HR_DOCUMENT_ENCRYPTION_KEY || '', 'base64').length === 32;
}

// 回傳 { errors, warnings }：errors 非空時 server.js 拒絕啟動。
export function validateConfig(env = process.env) {
  const errors = [];
  const warnings = [];
  const production = env.NODE_ENV === 'production';
  const strict = env.HR_CONFIG_STRICT !== 'off';
  // 關鍵項缺失：production 且 strict 時拒啟，否則警告。
  const critical = (message) => {
    if (production && strict) errors.push(message);
    else warnings.push(message);
  };

  if (!isSet(env, 'DATABASE_URL')) {
    // 既有行為：沒有連線字串直接拒啟，不受 HR_CONFIG_STRICT 影響。
    errors.push('DATABASE_URL 未設定，無法連接資料庫（見 .env.example）。');
  }
  if (!isSet(env, 'NEXTAUTH_SECRET') && !isSet(env, 'AUTH_SECRET')) {
    critical('NEXTAUTH_SECRET（或 AUTH_SECRET）未設定：登入 session 與通話簽章沒有密鑰。請在 .env 設定後重啟。');
  }
  if (!documentKeyValid(env)) {
    critical('HR_DOCUMENT_ENCRYPTION_KEY 未設定或不是 32 bytes Base64：文件上傳會失敗、照片退回明文。請在 .env 設定後重啟（產生方式見 .env.example）。');
  }

  const rawAdmin = [env.ADMIN_EMAILS, env.HR_ADMIN_EMAILS].filter(Boolean).join(',').toLowerCase();
  if (rawAdmin.split(',').map(x => x.trim()).includes(PLACEHOLDER_ADMIN_EMAIL)) {
    warnings.push(`ADMIN_EMAILS 含 placeholder ${PLACEHOLDER_ADMIN_EMAIL}，已忽略不計為管理員；請改填真實管理員信箱。`);
  }
  if (adminEmailsFromEnv(env).length === 0 && !isSet(env, 'HR_ADMIN_LINE_USER_IDS')) {
    // DB 裡可能已有 system_admin 會員，所以只警告不拒啟。
    warnings.push('未設定任何環境管理員（ADMIN_EMAILS／HR_ADMIN_EMAILS／HR_ADMIN_LINE_USER_IDS 皆空）；若資料庫也沒有 system_admin，將無人能管理系統。');
  }
  if (production) {
    for (const name of ['NEXTAUTH_URL', 'APP_ORIGIN']) {
      if (!isSet(env, name) || /localhost|127\.0\.0\.1/.test(env[name])) {
        warnings.push(`${name} 未設定或指向 localhost，正式環境的登入回呼／連結可能錯誤。`);
      }
    }
  }

  // 半套設定（只填一半）幾乎都是漏填，功能會靜默停用：警告現形，不拒啟。
  const pairs = [
    ['OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'Google OIDC 登入'],
    ['LINE_LOGIN_CHANNEL_ID', 'LINE_LOGIN_CHANNEL_SECRET', 'LINE 登入'],
    ['LINE_MESSAGING_CHANNEL_SECRET', 'LINE_MESSAGING_CHANNEL_ACCESS_TOKEN', 'LINE Messaging'],
    ['HR_PUSH_VAPID_PUBLIC_KEY', 'HR_PUSH_VAPID_PRIVATE_KEY', '網頁推播'],
  ];
  for (const [a, b, label] of pairs) {
    if (isSet(env, a) !== isSet(env, b)) {
      warnings.push(`${label} 設定不完整：${a} 與 ${b} 只設定了其中一個，功能不會啟用。`);
    }
  }
  const livekit = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'].filter(name => isSet(env, name));
  if (livekit.length > 0 && livekit.length < 3) {
    warnings.push('LiveKit SFU 設定不完整：LIVEKIT_URL／LIVEKIT_API_KEY／LIVEKIT_API_SECRET 需三個都設定，否則維持直連通話。');
  }
  const transport = String(env.MAIL_TRANSPORT || 'auto').trim().toLowerCase();
  if (transport === 'resend' && !isSet(env, 'RESEND_API_KEY')) {
    warnings.push('MAIL_TRANSPORT=resend 但 RESEND_API_KEY 未設定，email 通知寄不出去。');
  }
  if (transport === 'smtp' && !isSet(env, 'SMTP_HOST')) {
    warnings.push('MAIL_TRANSPORT=smtp 但 SMTP_HOST 未設定，email 通知寄不出去。');
  }

  for (const [name, allowed] of Object.entries(HR_SWITCHES)) {
    if (isSet(env, name) && !allowed.includes(env[name].trim())) {
      warnings.push(`${name}=${env[name].trim()} 不是合法值（可用：${allowed.join('／')}），程式會當成預設行為，可能與預期相反。`);
    }
  }

  return { errors, warnings };
}

const mark = (env, name) => (isSet(env, name) ? '已設定' : '未設定');

// 啟動摘要：只印非密鑰值（網址、開關）與密鑰的「有／無」，不印密鑰、信箱、ID 本身。
export function configSummaryLines(env = process.env) {
  const switches = Object.keys(HR_SWITCHES)
    .map(name => `${name}=${isSet(env, name) ? env[name].trim() : '(預設)'}`)
    .join(' ');
  const rootIds = (env.HR_ADMIN_LINE_USER_IDS || '').split(',').map(x => x.trim()).filter(Boolean).length;
  return [
    `[config] NODE_ENV=${env.NODE_ENV || '(未設定)'} NEXTAUTH_URL=${env.NEXTAUTH_URL || '(未設定)'} APP_ORIGIN=${env.APP_ORIGIN || '(未設定)'}`,
    `[config] 密鑰：DATABASE_URL ${mark(env, 'DATABASE_URL')}、NEXTAUTH_SECRET ${mark(env, 'NEXTAUTH_SECRET')}、HR_DOCUMENT_ENCRYPTION_KEY ${documentKeyValid(env) ? '已設定且有效' : '未設定或無效'}、LINE 登入 ${mark(env, 'LINE_LOGIN_CHANNEL_SECRET')}、LINE Messaging ${mark(env, 'LINE_MESSAGING_CHANNEL_ACCESS_TOKEN')}、推播 VAPID ${mark(env, 'HR_PUSH_VAPID_PRIVATE_KEY')}`,
    `[config] 管理員：環境信箱 ${adminEmailsFromEnv(env).length} 個、LINE root ${rootIds} 個（另可能有資料庫 system_admin）`,
    `[config] 開關：${switches}`,
  ];
}

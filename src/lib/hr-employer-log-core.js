// 雇主會員的「操作紀錄」：記錄雇主自己做了什麼（登入、建立需求單、挑選與錄用、上傳文件、編輯資料），
// 以及管理者、台灣仲介、菲律賓仲介對這位雇主的資料所做的處理（包含代雇主挑選、面試、錄用）。
// 不 import '@/…'，所以 node:test 可以直接測試（資料庫的讀寫在 hr-employer-log.js）。
//
// 誰能看：
//   雇主本人 → 只看得到自己的紀錄（看不到其他人的姓名，只看到身分，例如「台灣仲介」「系統管理員」）。
//   系統管理者 → 看得到所有雇主的紀錄與操作人員姓名。
//   仲介、工作者、訓練中心 → 看不到（仲介的操作仍會被記錄，但只有系統管理者看得到）。
// 紀錄只新增、不提供修改或刪除的介面；雇主資料被刪除後紀錄仍保留（employer_id 不設外鍵）。

export const EMPLOYER_LOG_PAGE_SIZE = 50;

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;

// action 存代碼，畫面再依語言顯示。
export const EMPLOYER_LOG_ACTIONS = {
  login: { zh: '登入', en: 'Signed in' },
  create: { zh: '建立', en: 'Created' },
  edit: { zh: '編輯', en: 'Edited' },
  update: { zh: '更新', en: 'Updated' },
  delete: { zh: '刪除', en: 'Deleted' },
  enable: { zh: '啟用', en: 'Enabled' },
  disable: { zh: '停用', en: 'Disabled' },
  assign: { zh: '指派', en: 'Assigned' },
  recommend: { zh: '指定', en: 'Designated' },
  pick: { zh: '挑選', en: 'Picked' },
  interview: { zh: '面試', en: 'Interview' },
  withdraw: { zh: '撤回', en: 'Withdrawn' },
  cancel: { zh: '取消', en: 'Cancelled' },
  deposit: { zh: '訂金', en: 'Deposit' },
  upload: { zh: '上傳', en: 'Uploaded' },
};

// 操作人員的身分（actor_role）。台灣仲介與菲律賓仲介都是 agency，畫面上統稱「仲介」。
export const EMPLOYER_LOG_ACTOR_ROLES = {
  employer: { zh: '雇主本人', en: 'Employer' },
  agency: { zh: '仲介', en: 'Agency' },
  admin: { zh: '系統管理員', en: 'Administrator' },
  system: { zh: '系統', en: 'System' },
};

const INTERVIEW_STATUS = {
  scheduled: ['安排了面試', 'scheduled an interview'],
  passed: ['錄用了', 'hired'],
  rejected: ['未錄用', 'did not hire'],
};

const label = value => String(value ?? '').trim();
const q = value => `「${value}」`;
const e = value => `"${value}"`;
const result = (action, zh, en) => ({ action, zh, en });
const either = (flag, yes, no) => result(...(flag ? yes : no));

// 這個 type 的操作是否可能跟某位雇主有關（先用它快速略過不相關的操作，避免多餘的資料庫查詢）。
const EMPLOYER_RELATED_TYPES = new Set([
  'employer', 'job-order', 'job-order-admin-create', 'job-order-admin-update', 'job-order-admin-status',
  'job-order-admin-assignment', 'job-order-admin-philippines-assignment', 'job-order-candidate',
  'job-order-employer-candidate', 'job-order-candidate-interview', 'job-order-candidate-withdraw', 'job-order-candidate-deposit',
  'job-order-employer-cancel', 'job-order-employer-withdraw', 'job-order-update',
]);
export const isEmployerRelatedType = type => EMPLOYER_RELATED_TYPES.has(type);

// 這些操作原本是雇主自己做的；管理者或台灣仲介代做時，敘述要註明「代雇主」。
const ON_BEHALF_TYPES = new Set(['job-order', 'job-order-admin-create', 'job-order-employer-candidate', 'job-order-candidate-interview', 'job-order-employer-cancel', 'job-order-employer-withdraw', 'job-order-update']);

const withItem = (name, zh, en) => (name ? [`${zh}${q(name)}`, `${en} ${e(name)}`] : [zh, en]);

const POST_DESCRIBERS = {
  employer: () => result('create', '建立了雇主資料', 'Created the employer profile'),
  'job-order': ({ n }) => result('create', ...withItem(n, '建立了需求單', 'Created a job order')),
  'job-order-admin-create': ({ n }) => result('create', ...withItem(n, '建立了需求單', 'Created a job order')),
  'job-order-admin-assignment': () => result('assign', '指派了台灣仲介', 'Assigned a Taiwan agency'),
  'job-order-admin-philippines-assignment': () => result('assign', '指派了菲律賓仲介', 'Assigned Philippines agencies'),
  'job-order-candidate': ({ n }) => result('recommend', ...withItem(n, '指定了工作者', 'Designated worker')),
  'job-order-employer-candidate': ({ n }) => result('pick', ...withItem(n, '挑選了工作者', 'Picked worker')),
};

const DELETE_DESCRIBERS = {
  employer: () => result('delete', '刪除了雇主資料', 'Deleted the employer profile'),
  'job-order': () => result('delete', '刪除了需求單', 'Deleted a job order'),
};

function describeEmployerEdit({ body }) {
  if (body.name !== undefined) return result('edit', '更新了雇主基本資料', 'Updated the employer profile');
  return either(body.status === 'inactive' || body.active === false,
    ['disable', '停用了雇主', 'Deactivated the employer'],
    ['enable', '啟用了雇主', 'Activated the employer']);
}

function describeInterview({ body, n }) {
  const status = Object.hasOwn(INTERVIEW_STATUS, body.status) ? INTERVIEW_STATUS[body.status] : null;
  if (!status) return null;
  const [zh, en] = status;
  if (body.status === 'scheduled') return result('interview', n ? `${zh}（${n}）` : zh, n ? `${en[0].toUpperCase()}${en.slice(1)} (${n})` : `${en[0].toUpperCase()}${en.slice(1)}`);
  return result('interview', n ? `${zh}${q(n)}` : `${zh}這位工作者`, n ? `${en[0].toUpperCase()}${en.slice(1)} ${e(n)}` : `${en[0].toUpperCase()}${en.slice(1)} the worker`);
}

const PATCH_DESCRIBERS = {
  employer: describeEmployerEdit,
  'job-order-admin-update': () => result('edit', '修改了需求單', 'Edited a job order'),
  'job-order-update': () => result('edit', '修改了需求單', 'Edited a job order'),
  'job-order-admin-status': () => result('update', '變更了需求單狀態', 'Changed the job order status'),
  'job-order-candidate-interview': describeInterview,
  'job-order-employer-cancel': () => result('cancel', '取消了需求單', 'Cancelled the job order'),
  'job-order-employer-withdraw': ({ n }) => result('withdraw', ...withItem(n, '撤回了人選', 'Withdrew candidate')),
  'job-order-candidate-withdraw': ({ n }) => result('withdraw', ...withItem(n, '撤回了指定的工作者', 'Withdrew the designation of worker')),
  'job-order-candidate-deposit': ({ n }) => result('deposit', ...withItem(n, '記錄了訂金：', 'Recorded a deposit:')),
};

const DESCRIBERS_BY_METHOD = { POST: POST_DESCRIBERS, DELETE: DELETE_DESCRIBERS };

// 依操作內容產生「做了什麼」的中英文敘述（主詞是操作人員，不含主詞）；回傳 null 代表不需要記錄。
// input: { method, type, body, name（工作者或需求單名稱）, onBehalf（不是雇主本人在操作） }
export function describeEmployerOperation({ method, type, body = {}, name = '', onBehalf = false } = {}) {
  const describers = DESCRIBERS_BY_METHOD[method] || PATCH_DESCRIBERS;
  const describe = Object.hasOwn(describers, type) ? describers[type] : null;
  const entry = describe ? describe({ body, n: label(name) }) : null;
  if (!entry) return null;
  if (!onBehalf || !ON_BEHALF_TYPES.has(type)) return entry;
  return { ...entry, zh: `代雇主${entry.zh}`, en: `${entry.en} on the employer's behalf` };
}

// 雇主上傳或刪除文件（不是經過 /api/hr 的那一類）的敘述。
export function describeEmployerDocument({ deleted = false, name, nameEn, filename }) {
  const zhName = label(name), enName = label(nameEn) || zhName, file = label(filename);
  return deleted
    ? result('delete', `刪除了文件${q(zhName)}${file ? `（${file}）` : ''}`, `Deleted document ${e(enName)}${file ? ` (${file})` : ''}`)
    : result('upload', `上傳了文件${q(zhName)}${file ? `（${file}）` : ''}`, `Uploaded document ${e(enName)}${file ? ` (${file})` : ''}`);
}

export function describeEmployerLogin() {
  return result('login', '登入了系統', 'Signed in');
}

// 看得到哪位雇主的紀錄：回傳 'self'（雇主本人）、'staff'（系統管理者）或 null（不能看）。
// employer: { id }
export function employerLogAudience(principal, employer) {
  if (!principal?.role || !employer) return null;
  if (principal.role === 'employer') return validId(principal.employer_id) && Number(principal.employer_id) === Number(employer.id) ? 'self' : null;
  if (principal.role === 'admin') return 'staff';
  return null;
}

// 是否看得到「操作人員姓名」：只有系統管理者看得到；雇主本人只看身分。
export function canSeeEmployerLogActorName(viewerRole) {
  return viewerRole === 'admin';
}

// 把資料庫的列整理成要回傳給畫面的樣子（依檢視者隱藏不該看的資料）。
export function shapeEmployerLogRow(row, viewerRole) {
  const showName = canSeeEmployerLogActorName(viewerRole);
  return {
    id: row.id,
    employer_id: row.employer_id,
    employer_name: row.employer_name,
    actor_role: row.actor_role,
    actor_name: showName ? row.actor_name : '',
    action: row.action,
    summary_zh: row.summary_zh,
    summary_en: row.summary_en,
    created_at: row.created_at,
  };
}

// 篩選條件整理：employerId 是雇主編號、q 是關鍵字、before 是上一頁最後一筆的編號。
export function normalizeEmployerLogFilters(params) {
  const get = key => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) ?? '';
  const employer = String(get('employerId')).trim();
  const keyword = String(get('q')).trim().slice(0, 80);
  const before = String(get('before')).trim();
  return {
    employerId: validId(employer) ? Number(employer) : null,
    q: keyword,
    beforeId: validId(before) ? Number(before) : null,
  };
}

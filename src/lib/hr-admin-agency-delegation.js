// 系統管理者代台灣／菲律賓仲介操作時的共用規則。
// 這裡不放資料庫或 '@/…' 依賴，node:test 可以直接測試；資料庫查詢在 hr-admin-agency-delegation-store.js。

export const ADMIN_AGENCY_TYPES = {
  taiwan: { zh: '台灣仲介', en: 'Taiwan agency' },
  philippines: { zh: '菲律賓仲介', en: 'Philippines agency' },
};

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;

// 只有系統管理者可以指定「代哪間仲介」。仲介已登入時不能靠這個參數切換到別的機構。
export function normalizeAdminAgencyId(principal, requested, expectedType = null) {
  if (principal?.role !== 'admin' || !validId(requested)) return null;
  if (expectedType && !Object.prototype.hasOwnProperty.call(ADMIN_AGENCY_TYPES, expectedType)) return null;
  return Number(requested);
}

// agency 是資料庫查到的 { id, name, agency_type }；用來產生稽核摘要與動作代碼。
export function adminAgencyContext(agency, expectedType = null) {
  const type = String(agency?.agency_type || expectedType || '');
  if (!Object.prototype.hasOwnProperty.call(ADMIN_AGENCY_TYPES, type)) return null;
  const id = validId(agency?.id) ? Number(agency.id) : null;
  const name = String(agency?.name || '').trim();
  if (!id || !name) return null;
  return { id, name, type };
}

// 系統管理員操作紀錄的摘要前綴。actorName 本身已經是管理者姓名，所以不再重複一次名字。
export function delegatedAgencyPrefix(agency) {
  if (!agency) return '';
  const type = ADMIN_AGENCY_TYPES[agency.type];
  return type ? `代${type.zh}「${agency.name}」` : '';
}

export function delegatedAgencyEnPrefix(agency) {
  if (!agency) return '';
  const type = ADMIN_AGENCY_TYPES[agency.type];
  return type ? `on behalf of ${type.en} "${agency.name}"` : '';
}

// 把管理者在 /api/hr 的中文動作轉成仲介操作紀錄的代碼（AGENCY_AUDIT_ACTIONS）。
const ACTION_CODES = { 新增: 'create', 編輯: 'edit', 更新: 'update', 刪除: 'delete', 移除: 'remove', 啟用: 'enable', 停用: 'disable', 核准: 'approve', 退回: 'return', 指定: 'recommend', 撤回: 'withdraw', 上傳: 'upload' };
export const adminAgencyActionCode = action => ACTION_CODES[String(action)] || 'update';

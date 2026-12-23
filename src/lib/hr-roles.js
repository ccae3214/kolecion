// 角色定義的單一事實來源（第一性審查第 12 項）。
// 過去管理員身分有三套表示法（DB role='system_admin'、API payload role='admin'、
// admin_scope='system'），角色名稱表至少五份且 agency 標籤不一致。
// 新程式 import 這裡；字面量 'worker' 等逐步替換，不必一次改完 298 處。
// 純函式、不碰資料庫，前後端與 node:test 都可直接用。

export const ROLES = Object.freeze({
  WORKER: 'worker',
  EMPLOYER: 'employer',
  AGENCY: 'agency',
  TRAINING_CENTER: 'training_center',
  SYSTEM_ADMIN: 'system_admin',
  // API payload 專用：env 綁定管理員在 payload 裡的 role 值（不是 DB role）。
  ADMIN_PAYLOAD: 'admin',
});

export const HR_ROLES = new Set([ROLES.WORKER, ROLES.EMPLOYER, ROLES.AGENCY, ROLES.TRAINING_CENTER]);
export const HR_MEMBER_ROLES = new Set([...HR_ROLES, ROLES.SYSTEM_ADMIN]);

// 中文角色名稱（單一份；agency 統一「仲介機構員工」）。
export const ROLE_NAMES = Object.freeze({
  worker: '工作者', employer: '雇主', agency: '仲介機構員工',
  training_center: '訓練中心', system_admin: '系統管理者', admin: '系統管理者',
});

export const roleName = role => ROLE_NAMES[role] || role || '—';

// 是否為系統管理者身分：DB role、admin_scope、payload role 三種表示法都認。
export function isSystemAdminPrincipal(principal) {
  if (!principal) return false;
  return principal.role === ROLES.SYSTEM_ADMIN
    || principal.role === ROLES.ADMIN_PAYLOAD
    || principal.admin_scope === 'system'
    || principal.adminScope === 'system';
}

// 會員列的類型標籤（管理端會員清單用）：系統管理者／仲介管理者／台灣仲介／菲律賓仲介／角色名。
export function memberTypeLabel(row) {
  if (!row) return '待管理者指派';
  if (row.admin_scope === 'system' || row.role === ROLES.SYSTEM_ADMIN) return '系統管理者';
  if (row.admin_scope === 'agency') return '仲介管理者';
  if (row.role === ROLES.AGENCY) {
    return row.agency_type === 'taiwan' ? '台灣仲介'
      : row.agency_type === 'philippines' ? '菲律賓仲介' : '仲介機構員工';
  }
  return ROLE_NAMES[row.role] || '待管理者指派';
}

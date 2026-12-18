import { adminAgencyContext, normalizeAdminAgencyId } from './hr-admin-agency-delegation.js';

// 系統管理者指定代的機構必須真的存在、類型正確且仍在啟用中；不接受前端只傳一個哪都能過的 agencyId。
export async function resolveDelegatedAgency(pool, principal, requested, expectedType) {
  const id = normalizeAdminAgencyId(principal, requested, expectedType);
  if (!id) return null;
  const { rows } = await pool.query('SELECT id,name,agency_type FROM hr_agencies WHERE id=$1 AND agency_type=$2 AND active=TRUE', [id, expectedType]);
  return adminAgencyContext(rows?.[0], expectedType);
}

// PATCH／DELETE 沒有 agencyId 時，由資料列反查隸屬機構，仍然要通過同樣的類型與啟用檢查。
export async function delegatedAgencyFromRow(pool, principal, agencyId, expectedType) {
  return resolveDelegatedAgency(pool, principal, agencyId, expectedType);
}

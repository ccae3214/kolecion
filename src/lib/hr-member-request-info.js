// 仲介類會員申請時附的資料：聯絡電話，以及「找不到我的公司」時要新增的仲介公司資料。
// 純函式、不 import '@/…'，node:test 可直接測試。畫面顯示文字都在 hr-translations-registration.js，這裡只回傳錯誤代碼。

export const REQUEST_INFO_LIMITS = { phone: 40, name: 160, businessId: 40, licenseNo: 80 };

// 錯誤代碼 → 中文備用說明（畫面依語言顯示中文或英文）。
export const REQUEST_INFO_ERRORS = {
  phone_required: '請填寫聯絡電話。',
  phone_invalid: '聯絡電話只能包含數字、空格與 + - ( ) # . 符號。',
  agency_name_required: '請填寫仲介公司名稱。',
  business_id_invalid: '統一編號必須是 8 位數字。',
  license_required: '請填寫仲介許可證字號。',
};

const clean = (value, max) => (typeof value === 'string' ? value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');

// 回傳 { error: 代碼 } 或 { value }。value 為 null 代表這類申請不需要附加資料（訓練中心）。
// 工作者申請必填電話（第四輪第 8 項）：審核時與仲介已建 worker 比對候選，不自動合併。
// 雇主選填電話；仲介必填電話，「找不到我的公司」再附新公司資料。
// agencyType：台灣仲介要 8 碼統一編號；菲律賓仲介的公司登記編號格式不同，所以選填。
export function normalizeRequestInfo(role, agencyType, input = {}) {
  const L = REQUEST_INFO_LIMITS;
  const phone = clean(input?.phone, L.phone);
  if (role === 'worker' || role === 'employer') {
    if (role === 'worker' && !phone) return { error: 'phone_required' };
    if (phone && !/^[0-9+()\-#.\s]{6,40}$/.test(phone)) return { error: 'phone_invalid' };
    return { value: phone ? { phone, newAgency: null } : null };
  }
  if (role !== 'agency') return { value: null };
  if (!phone) return { error: 'phone_required' };
  if (!/^[0-9+()\-#.\s]{6,40}$/.test(phone)) return { error: 'phone_invalid' };
  const wantsNew = input?.newAgency && typeof input.newAgency === 'object';
  if (!wantsNew) return { value: { phone, newAgency: null } };
  const type = agencyType === 'philippines' ? 'philippines' : 'taiwan';
  const name = clean(input.newAgency.name, L.name);
  if (!name) return { error: 'agency_name_required' };
  const businessId = clean(input.newAgency.businessId, L.businessId);
  if (type === 'taiwan' ? !/^\d{8}$/.test(businessId) : businessId && !/^[0-9A-Za-z\-\s]+$/.test(businessId)) return { error: 'business_id_invalid' };
  const licenseNo = clean(input.newAgency.licenseNo, L.licenseNo);
  if (!licenseNo) return { error: 'license_required' };
  return { value: { phone, newAgency: { name, agencyType: type, businessId, licenseNo } } };
}

// 讀回資料庫裡的 JSON（可能是字串、物件或空值）。
export function readRequestInfo(raw) {
  try {
    const info = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!info || typeof info !== 'object') return null;
    return { phone: typeof info.phone === 'string' ? info.phone : '', newAgency: info.newAgency && typeof info.newAgency === 'object' ? info.newAgency : null };
  } catch { return null; }
}

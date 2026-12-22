// 帳號綁定防分裂（第四輪第 8 項）的純函式：電話正規化與候選比對、
// 自助綁定第二種登入方式的驗證。原則：電話相同只提示候選、絕不自動合併不同人。

// 電話正規化：只留數字，去掉國際碼前綴（+63／0063／+886）與開頭 0，
// 讓「0917…」「+63 917…」「917…」比對得起來。太短回傳 ''（不拿來比對）。
export function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  for (const code of ['63', '886']) {
    if (digits.startsWith(code) && digits.length > code.length + 7) { digits = digits.slice(code.length); break; }
  }
  digits = digits.replace(/^0+/, '');
  return digits.length >= 7 ? digits : '';
}

export const phonesMatch = (a, b) => {
  const left = normalizePhone(a), right = normalizePhone(b);
  return !!left && left === right;
};

// 審核註冊時的候選清單：同仲介、尚未綁定帳號的 worker；
// 電話相同標 phoneMatch（提示管理員優先確認），姓名相同標 nameMatch。
// 只排序提示，不自動選定——綁定與否由管理員決定。
export function bindingCandidates(workers = [], { phone = '', name = '' } = {}) {
  const wantedName = String(name || '').trim().toLowerCase();
  return (workers || [])
    .filter(worker => worker && !worker.bound_member_id)
    .map(worker => ({
      ...worker,
      phoneMatch: phonesMatch(phone, worker.phone),
      nameMatch: !!wantedName && String(worker.name || '').trim().toLowerCase() === wantedName,
    }))
    .sort((a, b) => Number(b.phoneMatch) - Number(a.phoneMatch)
      || Number(b.nameMatch) - Number(a.nameMatch)
      || String(a.name || '').localeCompare(String(b.name || '')));
}

// 自助綁定（我的資料）：補上缺少的登入方式。
// current：{ email, lineUserId, hasPassword }；input：{ email, password }（LINE 走交接流程另行綁定）。
// 回傳 { error } 或 { email, password }（只包含要更新的欄位）。
export function validateSelfBind(current = {}, input = {}) {
  const email = String(input.email || '').trim().toLowerCase();
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email && !password) return { error: '請填寫要綁定的 Email 或設定密碼。' };
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: '請填寫有效的 Email。' };
  if (email && current.email && email !== String(current.email).trim().toLowerCase()) {
    return { error: '此帳號已綁定其他 Email，如需更換請聯絡管理員。' };
  }
  if (password && password.length < 10) return { error: '密碼至少需要 10 個字元。' };
  if (password && !email && !current.email) return { error: '設定密碼前請先綁定 Email（密碼登入以 Email 為帳號）。' };
  const out = {};
  if (email && !current.email) out.email = email;
  if (password) out.password = password;
  if (!Object.keys(out).length) return { error: '此登入方式已綁定，不需要重複設定。' };
  return out;
}

export const MEMBER_LANGUAGES = ['zh', 'en', 'tl'];
export const isMemberLanguage = value => MEMBER_LANGUAGES.includes(value);

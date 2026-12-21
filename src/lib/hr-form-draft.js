"use client";

// 長表單草稿保存（第三輪第 15 項）：建工作者表單輸入存 sessionStorage，
// 重開還原、送出成功清除；關分頁就消失（不跨裝置、不長期留個資）。
// 敏感欄位永不存：密碼、token、簽名、照片（base64 大又敏感）一律剔除。

const PREFIX = 'hr-form-draft:';
const SENSITIVE_KEY = /password|passwd|token|secret|signature|photoDataUrl/i;

function defaultStorage() {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}

// 遞迴剔除敏感欄位與 data: URL（照片／簽名圖），其餘原樣保留。
export function sanitizeDraft(value) {
  if (Array.isArray(value)) return value.map(sanitizeDraft);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[key] = sanitizeDraft(item);
    }
    return out;
  }
  if (typeof value === 'string' && value.startsWith('data:')) return '';
  return value;
}

export function readFormDraft(key, storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? sanitizeDraft(parsed) : null;
  } catch { return null; }
}

export function writeFormDraft(key, value, storage = defaultStorage()) {
  try { storage?.setItem(PREFIX + key, JSON.stringify(sanitizeDraft(value))); } catch { /* 隱私模式寫不進去就只留 state */ }
}

export function clearFormDraft(key, storage = defaultStorage()) {
  try { storage?.removeItem(PREFIX + key); } catch { /* 同上 */ }
}

// 穩定字串化（key 排序）比對表單是否被改過，給未儲存提醒用。
// 比對含密碼：只打了密碼也算未儲存（但密碼本身不進草稿）。
// 照片不算：編輯時照片是非同步載入的，載入完成不該被誤判成使用者改過表單。
function stripPhoto(value) {
  if (Array.isArray(value)) return value.map(stripPhoto);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'photoDataUrl') continue;
      out[key] = stripPhoto(item);
    }
    return out;
  }
  return value;
}
function stableText(value) {
  if (Array.isArray(value)) return `[${value.map(stableText).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableText(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function formChanged(current, initial) {
  return stableText(stripPhoto(current)) !== stableText(stripPhoto(initial));
}

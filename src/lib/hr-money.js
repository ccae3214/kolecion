// 全站金額格式的單一來源（第三輪第 6 項）：
//   TWD → NT$6,000（符號與數字之間不加空白）
//   PHP → ₱20,000
// 以前有三套寫法（NT$6,000／NT$ 12,000／PHP 20,000），一律收斂到這支函式。
// 訓練中心課程費用（HrTrainingCenterWorkspace）不在本輪範圍，仍是「PHP 35,000」寫法。
export const CURRENCY_SYMBOLS = { TWD: 'NT$', PHP: '₱' };

export function formatMoney(amount, currency = 'TWD') {
  const symbol = CURRENCY_SYMBOLS[currency] || `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

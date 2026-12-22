// 學費收費紀錄：Kolecion 管理者記錄學員是否已繳費，沒收到錢的學員不能上課。
// 純函式、不依賴資料庫，後端、畫面與測試共用。
import { formatMoney } from './hr-money.js';

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'gcash', 'other'];
export const PAYMENT_CURRENCIES = new Set(['PHP', 'TWD', 'USD']);

export const isPaid = row => row?.payment_status === 'paid';
// 部分繳費（第二輪第 9 項）：中心記了收費但金額未滿課程費用 → partial，
// 學員可唯讀預覽單元標題（不開學習內容），補齊後才開通。
export const isPartiallyPaid = row => row?.payment_status === 'partial';

const dateOf = value => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? undefined : value;
};
// 金額：空白＝未填（null）；0 以上、最多兩位小數；格式不對回傳 undefined。
const moneyOf = value => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100000000 ? Math.round(n * 100) / 100 : undefined;
};

// 把管理者送來的收費資料整理成要寫入 hr_tc_enrollments 的欄位；格式不對回傳 { error }。
// course：該班別所屬課程（用來帶入預設金額與幣別）；today：YYYY-MM-DD（預設收費日期）。
export function paymentFieldsOf(body, course, today) {
  if (typeof body?.paid !== 'boolean') return { error: '請選擇已收費或未收費。' };
  if (!body.paid) {
    return { fields: { payment_status: 'unpaid', amount_paid: null, payment_currency: course?.currency || 'PHP', paid_date: null, payment_method: '', payment_note: noteOf(body.note) } };
  }
  const amount = moneyOf(body.amountPaid);
  if (amount === undefined) return { error: '收到的金額必須是 0 以上的數字。' };
  const paidAmount = amount === null ? (course?.fee == null ? null : Number(course.fee)) : amount;
  if (paidAmount === null || paidAmount <= 0) return { error: '請輸入收到的金額。' };
  const paidDate = dateOf(body.paidDate ?? '');
  if (paidDate === undefined) return { error: '收費日期格式不正確。' };
  const method = PAYMENT_METHODS.includes(body.method) ? body.method : 'cash';
  const currency = PAYMENT_CURRENCIES.has(body.currency) ? body.currency : (course?.currency || 'PHP');
  // 金額未滿課程費用（同幣別才比）＝部分繳費：不開通學習、只開唯讀預覽。
  // 課程沒設定費用或幣別不同無法判定足額，維持中心記錄即開通的既有語意。
  const fee = course?.fee == null ? null : Number(course.fee);
  const partial = fee !== null && fee > 0 && currency === (course?.currency || 'PHP') && paidAmount < fee;
  return { fields: { payment_status: partial ? 'partial' : 'paid', amount_paid: paidAmount, payment_currency: currency, paid_date: paidDate || today, payment_method: method, payment_note: noteOf(body.note) }, partial };
}

// 學員「我已繳費」回報（第二輪第 9 項）：學員填金額／方式／備註送中心確認，
// 回報本身不開通；中心一鍵核准才走 paymentFieldsOf 記收費。格式不對回傳 { error }。
export function paymentReportFieldsOf(body) {
  const amount = moneyOf(body?.amountPaid);
  if (amount === undefined || amount === null || amount <= 0) return { error: '請輸入你已繳的金額。' };
  const method = PAYMENT_METHODS.includes(body?.method) ? body.method : 'cash';
  return { fields: { amount, method, note: noteOf(body?.note) } };
}
const noteOf = value => typeof value === 'string' ? value.trim().slice(0, 300) : '';

// 中心繳費方式（hr_training_centers.payment_instructions）：中心自己填的自由文字，
// 例如 GCash 號碼與戶名、銀行帳號、現金繳交地點；催繳通知與學員端未繳提示會帶入。
// 系統沒有既有的繳費方式欄位（payment_method 只是收費紀錄的列舉），所以用一欄自由文字，
// 不拆 GCash／銀行等結構化欄位，中心填什麼學員就看到什麼。空白＝未設定。
export const PAYMENT_INSTRUCTIONS_MAX = 1000;
export function normalizePaymentInstructions(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').split('\n').map(line => line.trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, PAYMENT_INSTRUCTIONS_MAX).trim();
}
// 帶標題的繳費方式文字（三語）；未設定回傳空字串，文案就維持「請聯絡訓練中心」。
export function paymentInstructionsText(value, language) {
  const instructions = normalizePaymentInstructions(value);
  if (!instructions) return '';
  const label = { zh: '繳費方式：', en: 'How to pay:', tl: 'Paano magbayad:' }[language];
  return label ? `${label}\n${instructions}` : '';
}

// 繳費期限就是開課日：系統沒有另外的繳費期限欄位，有開課日才顯示，不編造日期。
// 回傳 { amountText, deadlineText }，沒有資料的欄位是空字串（文案就省略該行）。
export function tuitionDueText({ fee, currency, startDate, today }, language) {
  const amountText = fee == null || fee === '' || !(Number(fee) > 0) ? '' : formatMoney(fee, currency || 'PHP');
  const start = typeof startDate === 'string' ? startDate.slice(0, 10) : '';
  let deadlineText = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    const started = today && start <= today;
    deadlineText = {
      zh: started ? `課程已於 ${start} 開課，請儘快繳費。` : `請於開課日 ${start} 前繳費。`,
      en: started ? `The class started on ${start}. Please pay as soon as possible.` : `Please pay before the class starts on ${start}.`,
      tl: started ? `Nagsimula na ang klase noong ${start}. Pakibayaran sa lalong madaling panahon.` : `Pakibayaran bago magsimula ang klase sa ${start}.`,
    }[language] || '';
  }
  return { amountText, deadlineText };
}

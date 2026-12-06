// 費用與請款（請款單、收款對帳）的純函式與常數，不碰資料庫，方便測試。資料庫的部分在 hr-billing-store.js。
//
// 流程：台灣仲介（或管理者）針對一個案件開立請款單（付款人：雇主或外國人、費用項目、金額、到期日）
//   → 收到款項時登記「收款」（可分次、可部分收款）→ 系統依已登記的收款自動算出「未收／部分收款／已收清」。
// 金額一律是新臺幣整數。請款單與收款都不會被刪除，填錯只能「作廢」（保留紀錄與原因），因為這是財務紀錄。
// 這裡只做「記帳與對帳」，不開立統一發票，也不檢查法規的收費上限；費用是否合法請依
// 《私立就業服務機構許可及管理辦法》與「法定留存紀錄」裡的收據存根處理。

export const MAX_BILLING_AMOUNT = 10000000;

export const BILLING_FEE_TYPES = ['service_fee', 'intro_fee', 'registration_fee', 'medical_fee', 'training_fee', 'visa_fee', 'other'];
export const BILLING_PAYERS = ['employer', 'worker'];
export const BILLING_METHODS = ['transfer', 'cash', 'other'];
export const BILLING_STATUSES = ['unpaid', 'partial', 'paid', 'void'];

export const MAX_DESCRIPTION_LENGTH = 200;
export const MAX_NOTE_LENGTH = 300;
export const MAX_REASON_LENGTH = 300;

// 伺服器回傳的錯誤：code 給畫面依語言顯示，中文訊息給沒有對照時使用。
export const BILLING_ERRORS = {
  forbidden: '僅台灣仲介或系統管理者可以管理費用與請款。',
  bad_body: '請求內容不正確。',
  bad_case: '請選擇案件。',
  bad_invoice: '找不到請款單編號。',
  bad_payment: '找不到收款編號。',
  bad_payer: '請選擇付款人。',
  bad_fee_type: '請選擇費用項目。',
  bad_amount: '金額不正確，請輸入 1 到 10,000,000 的整數（新臺幣）。',
  bad_date: '日期格式不正確，請使用 YYYY-MM-DD。',
  bad_method: '請選擇收款方式。',
  bad_action: '不支援的操作。',
  description_long: '說明太長（最多 200 字）。',
  note_long: '備註太長（最多 300 字）。',
  reason_required: '請填寫作廢原因。',
  reason_long: '作廢原因太長（最多 300 字）。',
  case_not_found: '找不到此案件，或不屬於你的機構。',
  no_agency: '此案件沒有負責的台灣仲介，無法開立請款單。',
  invoice_not_found: '找不到此請款單，或不屬於你的機構。',
  payment_not_found: '找不到此收款，或不屬於你的機構。',
  invoice_void: '這張請款單已作廢，不能再登記收款。',
  already_void: '已經作廢。',
  overpay: '收款金額超過這張請款單的未收餘額。',
  has_payments: '這張請款單已有收款紀錄，請先作廢收款，再作廢請款單。',
  server: '操作失敗，請稍後再試。',
};

const text = value => String(value ?? '').trim();
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;

// 回傳 1 到 MAX_BILLING_AMOUNT 的整數（新臺幣）；不合法回傳 null。允許千分位逗號。
export function parseBillingAmount(value) {
  const cleaned = text(value).replace(/,/g, '');
  if (!/^\d{1,8}$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return amount >= 1 && amount <= MAX_BILLING_AMOUNT ? amount : null;
}

// 嚴格的 YYYY-MM-DD（會擋掉 2026-02-30 這種不存在的日期）。
export function isIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// 今天的日期（台灣時間，YYYY-MM-DD）。
export function taipeiToday(now = new Date()) {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

export function formatMoney(amount) {
  return `NT$ ${Number(amount || 0).toLocaleString('en-US')}`;
}

// 請款單編號：INV-年月-流水號（年月以建立時間的台灣時間為準）。
export function formatInvoiceNumber(id, createdAt) {
  const date = new Date(createdAt);
  const month = Number.isNaN(date.getTime()) ? '000000' : date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).slice(0, 7).replace('-', '');
  return `INV-${month}-${String(id).padStart(5, '0')}`;
}

// 開立請款單：回傳 { error: code } 或 { value }。到期日選填。
export function normalizeInvoiceInput(body) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.caseId)) return { error: 'bad_case' };
  if (!BILLING_PAYERS.includes(body.payer)) return { error: 'bad_payer' };
  if (!BILLING_FEE_TYPES.includes(body.feeType)) return { error: 'bad_fee_type' };
  const amount = parseBillingAmount(body.amount);
  if (amount === null) return { error: 'bad_amount' };
  const description = text(body.description);
  if (description.length > MAX_DESCRIPTION_LENGTH) return { error: 'description_long' };
  const dueDate = text(body.dueDate);
  if (dueDate && !isIsoDate(dueDate)) return { error: 'bad_date' };
  return { value: { caseId: Number(body.caseId), payer: body.payer, feeType: body.feeType, amount, description, dueDate: dueDate || null } };
}

// 登記收款：回傳 { error: code } 或 { value }。收款日預設今天（台灣時間），不能晚於今天。
export function normalizePaymentInput(body, today = taipeiToday()) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body.invoiceId)) return { error: 'bad_invoice' };
  const amount = parseBillingAmount(body.amount);
  if (amount === null) return { error: 'bad_amount' };
  const paidOn = text(body.paidOn) || today;
  if (!isIsoDate(paidOn) || paidOn > today) return { error: 'bad_date' };
  const method = text(body.method) || 'transfer';
  if (!BILLING_METHODS.includes(method)) return { error: 'bad_method' };
  const note = text(body.note);
  if (note.length > MAX_NOTE_LENGTH) return { error: 'note_long' };
  return { value: { invoiceId: Number(body.invoiceId), amount, paidOn, method, note } };
}

// 作廢請款單或收款：必須填原因。
export function normalizeVoidInput(body, idKey, badIdCode) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  if (!validId(body[idKey])) return { error: badIdCode };
  const reason = text(body.reason);
  if (!reason) return { error: 'reason_required' };
  if (reason.length > MAX_REASON_LENGTH) return { error: 'reason_long' };
  return { value: { id: Number(body[idKey]), reason } };
}

// 未收餘額（作廢的請款單餘額為 0）。
export function invoiceBalance(invoice) {
  if (invoice?.voided_at) return 0;
  return Math.max(0, Number(invoice?.amount || 0) - Number(invoice?.paid_amount || 0));
}

// 狀態：作廢 → void；收清 → paid；有收款但未收清 → partial；否則 unpaid。
export function invoiceStatus(invoice) {
  if (invoice?.voided_at) return 'void';
  const amount = Number(invoice?.amount || 0);
  const paid = Number(invoice?.paid_amount || 0);
  if (amount > 0 && paid >= amount) return 'paid';
  return paid > 0 ? 'partial' : 'unpaid';
}

// 逾期：還有未收餘額，而且到期日早於今天。
export function isInvoiceOverdue(invoice, today = taipeiToday()) {
  if (!invoice?.due_date || invoiceBalance(invoice) <= 0) return false;
  return String(invoice.due_date).slice(0, 10) < today;
}

// 對帳摘要：作廢的請款單不計入。
export function summarizeInvoices(invoices = [], today = taipeiToday()) {
  const summary = { count: 0, invoiced: 0, received: 0, outstanding: 0, overdueCount: 0, overdueAmount: 0 };
  for (const invoice of invoices) {
    if (invoice?.voided_at) continue;
    summary.count += 1;
    summary.invoiced += Number(invoice.amount || 0);
    summary.received += Math.min(Number(invoice.paid_amount || 0), Number(invoice.amount || 0));
    const balance = invoiceBalance(invoice);
    summary.outstanding += balance;
    if (isInvoiceOverdue(invoice, today)) { summary.overdueCount += 1; summary.overdueAmount += balance; }
  }
  return summary;
}

// 管理者與台灣仲介可以管理；回傳 { agencyId }（管理者為 null＝不限機構），沒有權限回傳 null。
export function billingActor(principal) {
  if (principal?.role === 'admin') return { agencyId: null };
  if (principal?.role === 'agency' && principal.agency_type === 'taiwan' && validId(principal.agency_id)) return { agencyId: Number(principal.agency_id) };
  return null;
}

// 這個操作者能不能動這個機構的資料。
export function canAccessAgency(actor, agencyId) {
  if (!actor) return false;
  return actor.agencyId === null || Number(actor.agencyId) === Number(agencyId);
}

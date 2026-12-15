"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import HrCaseFees from '@/components/HrCaseFees';
import {
  BILLING_FEE_TYPES, BILLING_METHODS, BILLING_PAYERS, formatMoney, invoiceBalance, invoiceStatus, isInvoiceOverdue, parseBillingAmount, summarizeInvoices, taipeiToday,
} from '@/lib/hr-billing';
import styles from './HrBilling.module.css';

// 費用與請款：針對案件開立請款單、登記收款（可分次）、自動對帳。台灣仲介看自己機構的資料，系統管理者看全部。
// 請款單與收款不能刪除，填錯用「作廢」。中文／英文文案都在 COPY；伺服器錯誤依 code 對應 COPY.errors。
const COPY = {
  zh: {
    title: '費用與請款',
    lead: '針對案件開立請款單、登記收款並自動對帳。這裡只做記帳與對帳，不開立統一發票；收費是否符合規定，請依「法定留存紀錄」的收據存根處理。請款單與收款不能刪除，填錯請使用「作廢」。',
    loading: '讀取中…', failRead: '無法讀取費用資料。', failSave: '儲存失敗', failAction: '操作失敗', saving: '儲存中…',
    caseFees: { title: '案件費用（PHP）', lead: '僅系統管理員可見；只顯示已錄用案件，工人與雇主頁面不會顯示。', hiredCase: '已錄用案件', none: '目前沒有已錄用案件。', failRead: '無法讀取已錄用案件。' },
    summary: { invoiced: '已開立', received: '已收款', outstanding: '未收餘額', overdue: '逾期未收' },
    unitCount: n => `${n} 張`,
    filters: { all: '全部', open: '未收清', overdue: '逾期', paid: '已收清', void: '已作廢' },
    add: '開立請款單', close: '收合', save: '開立', none: '沒有符合的請款單。',
    search: '搜尋請款單、案件、工作者、雇主或說明', clearSearch: '清除搜尋',
    case: '案件', chooseCase: '請選擇案件', noCases: '目前沒有可開單的案件。', payer: '付款人', payers: { employer: '雇主', worker: '外國人' },
    feeType: '費用項目', feeTypes: { service_fee: '服務費', intro_fee: '介紹費', registration_fee: '登記費', medical_fee: '體檢費', training_fee: '訓練費', visa_fee: '簽證／證件費', other: '其他' },
    amount: '金額（新臺幣）', dueDate: '到期日（選填）', description: '說明（選填）',
    statuses: { unpaid: '未收', partial: '部分收款', paid: '已收清', void: '已作廢' }, overdueTag: '逾期',
    due: '到期', paid: '已收', balance: '未收', createdBy: '開單', agency: '機構',
    recordPayment: '登記收款', paidOn: '收款日', method: '收款方式', methods: { transfer: '轉帳', cash: '現金', other: '其他' }, note: '備註（選填）', savePayment: '登記',
    payments: '收款紀錄', voidedPayment: '已作廢', reason: '原因',
    voidInvoice: '作廢請款單', voidPayment: '作廢收款',
    voidInvoicePrompt: '請輸入作廢請款單的原因（紀錄仍會保留）：', voidPaymentPrompt: '請輸入作廢這筆收款的原因（紀錄仍會保留）：',
    created: '請款單已開立。', paymentSaved: '收款已登記。', invoiceVoided: '請款單已作廢。', paymentVoided: '收款已作廢。',
    errors: {
      forbidden: '僅台灣仲介或系統管理者可以管理費用與請款。', bad_body: '請求內容不正確。', bad_case: '請選擇案件。', bad_invoice: '找不到請款單編號。', bad_payment: '找不到收款編號。',
      bad_payer: '請選擇付款人。', bad_fee_type: '請選擇費用項目。', bad_amount: '金額不正確，請輸入 1 到 10,000,000 的整數（新臺幣）。', bad_date: '日期格式不正確，請使用 YYYY-MM-DD。',
      bad_method: '請選擇收款方式。', bad_action: '不支援的操作。', description_long: '說明太長（最多 200 字）。', note_long: '備註太長（最多 300 字）。',
      reason_required: '請填寫作廢原因。', reason_long: '作廢原因太長（最多 300 字）。', case_not_found: '找不到此案件，或不屬於你的機構。', no_agency: '此案件沒有負責的台灣仲介，無法開立請款單。',
      invoice_not_found: '找不到此請款單，或不屬於你的機構。', payment_not_found: '找不到此收款，或不屬於你的機構。', invoice_void: '這張請款單已作廢，不能再登記收款。',
      already_void: '已經作廢。', overpay: '收款金額超過這張請款單的未收餘額。', has_payments: '這張請款單已有收款紀錄，請先作廢收款，再作廢請款單。', server: '操作失敗，請稍後再試。', origin: '請從本站提交資料。',
    },
  },
  en: {
    title: 'Fees & invoices',
    lead: 'Issue an invoice for a case, record payments and reconcile automatically. This only tracks billing and payments; it does not issue a uniform invoice (統一發票). Whether a fee is permitted is handled through the receipt stubs in “Statutory records”. Invoices and payments cannot be deleted; use “Void” if something was entered by mistake.',
    loading: 'Loading…', failRead: 'Unable to load the fee data.', failSave: 'Failed to save', failAction: 'Action failed', saving: 'Saving…',
    caseFees: { title: 'Case fees (PHP)', lead: 'Visible to system admins only. Only hired cases are listed; worker and employer pages never show them.', hiredCase: 'Hired case', none: 'There are no hired cases yet.', failRead: 'Could not load hired cases.' },
    summary: { invoiced: 'Invoiced', received: 'Received', outstanding: 'Outstanding', overdue: 'Overdue' },
    unitCount: n => `${n} ${n === 1 ? 'invoice' : 'invoices'}`,
    filters: { all: 'All', open: 'Unsettled', overdue: 'Overdue', paid: 'Paid in full', void: 'Voided' },
    add: 'Issue invoice', close: 'Close', save: 'Issue', none: 'No matching invoices.',
    search: 'Search invoice, case, worker, employer or description', clearSearch: 'Clear search',
    case: 'Case', chooseCase: 'Select a case', noCases: 'There are no cases to invoice yet.', payer: 'Payer', payers: { employer: 'Employer', worker: 'Foreign worker' },
    feeType: 'Fee type', feeTypes: { service_fee: 'Service fee', intro_fee: 'Introduction fee', registration_fee: 'Registration fee', medical_fee: 'Medical exam fee', training_fee: 'Training fee', visa_fee: 'Visa / permit fee', other: 'Other' },
    amount: 'Amount (NTD)', dueDate: 'Due date (optional)', description: 'Description (optional)',
    statuses: { unpaid: 'Unpaid', partial: 'Partly paid', paid: 'Paid in full', void: 'Voided' }, overdueTag: 'Overdue',
    due: 'Due', paid: 'Received', balance: 'Outstanding', createdBy: 'Issued by', agency: 'Agency',
    recordPayment: 'Record payment', paidOn: 'Payment date', method: 'Payment method', methods: { transfer: 'Bank transfer', cash: 'Cash', other: 'Other' }, note: 'Note (optional)', savePayment: 'Record',
    payments: 'Payments', voidedPayment: 'Voided', reason: 'Reason',
    voidInvoice: 'Void invoice', voidPayment: 'Void payment',
    voidInvoicePrompt: 'Enter the reason for voiding this invoice (the record is kept):', voidPaymentPrompt: 'Enter the reason for voiding this payment (the record is kept):',
    created: 'Invoice issued.', paymentSaved: 'Payment recorded.', invoiceVoided: 'Invoice voided.', paymentVoided: 'Payment voided.',
    errors: {
      forbidden: 'Only the Taiwan agency or an administrator can manage fees and invoices.', bad_body: 'The request is not valid.', bad_case: 'Please select a case.', bad_invoice: 'The invoice ID is not valid.', bad_payment: 'The payment ID is not valid.',
      bad_payer: 'Please select who pays.', bad_fee_type: 'Please select a fee type.', bad_amount: 'The amount is not valid. Enter a whole number from 1 to 10,000,000 (NTD).', bad_date: 'The date is not valid. Use YYYY-MM-DD.',
      bad_method: 'Please select a payment method.', bad_action: 'This action is not supported.', description_long: 'The description is too long (200 characters at most).', note_long: 'The note is too long (300 characters at most).',
      reason_required: 'Please enter a reason for voiding.', reason_long: 'The reason is too long (300 characters at most).', case_not_found: 'Case not found, or it does not belong to your agency.', no_agency: 'This case has no responsible Taiwan agency, so an invoice cannot be issued.',
      invoice_not_found: 'Invoice not found, or it does not belong to your agency.', payment_not_found: 'Payment not found, or it does not belong to your agency.', invoice_void: 'This invoice is voided, so no more payments can be recorded.',
      already_void: 'This has already been voided.', overpay: 'The payment is more than the outstanding balance of this invoice.', has_payments: 'This invoice has payments. Void the payments first, then void the invoice.', server: 'Something went wrong. Please try again later.', origin: 'Please submit from this site.',
    },
  },
};

const blankInvoice = () => ({ caseId: '', payer: 'employer', feeType: 'service_fee', amount: '', dueDate: '', description: '' });
const blankPayment = invoice => ({ amount: String(invoiceBalance(invoice) || ''), paidOn: taipeiToday(), method: 'transfer', note: '' });

export default function HrBilling({ admin = false }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [message, setMessage] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(blankInvoice);
  const [saving, setSaving] = useState(false);
  const [payingId, setPayingId] = useState(null);
  const [payForm, setPayForm] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [caseFees, setCaseFees] = useState({ loading: admin, cases: [], selectedId: '' });
  const [caseFeesError, setCaseFeesError] = useState(null);
  const errorOf = json => t.errors[json?.code] || json?.error;

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/hr/billing', { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failRead);
      setData(json);
    } catch (error) { setMessage({ type: 'error', text: error.message }); setData({ invoices: [], cases: [], summary: summarizeInvoices([]) }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（掛載時載入）
  useEffect(() => { void load(); }, [load]);

  // 案件費用只由系統管理員載入；台灣仲介的「費用與請款」完全不會碰到這個 API。
  const loadCaseFees = useCallback(async () => {
    if (!admin) return;
    try {
      const response = await fetch('/api/hr/case-fees', { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || t.caseFees.failRead);
      const cases = json.cases || [];
      setCaseFees(prev => ({ loading: false, cases, selectedId: cases.some(item => Number(item.id) === Number(prev.selectedId)) ? prev.selectedId : String(cases[0]?.id || '') }));
      setCaseFeesError(null);
    } catch (error) {
      setCaseFees({ loading: false, cases: [], selectedId: '' });
      setCaseFeesError(error.message);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- errorOf/t 只隨語言改變
  }, [admin, lang]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（僅系統管理員讀取）
  useEffect(() => { void loadCaseFees(); }, [loadCaseFees]);

  const today = taipeiToday();
  const invoices = data?.invoices;
  const keyword = search.trim().toLowerCase();
  const visible = useMemo(() => (invoices || []).filter(invoice => {
    const status = invoiceStatus(invoice);
    if (keyword) {
      const haystack = [invoice.invoice_number, invoice.id, invoice.case_label, invoice.description, invoice.agency_name, invoice.created_by, invoice.void_reason, invoice.amount, invoice.payer, t.payers[invoice.payer], invoice.fee_type, t.feeTypes[invoice.fee_type], t.statuses[status], ...(invoice.payments || []).map(payment => payment.note)];
      if (!haystack.some(value => String(value ?? '').toLowerCase().includes(keyword))) return false;
    }
    if (filter === 'open') return status === 'unpaid' || status === 'partial';
    if (filter === 'overdue') return isInvoiceOverdue(invoice, today);
    if (filter === 'paid') return status === 'paid';
    if (filter === 'void') return status === 'void';
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- t 只隨語言改變
  }), [invoices, filter, today, keyword, lang]);
  const summary = useMemo(() => summarizeInvoices(invoices || [], today), [invoices, today]);

  async function send(method, body, okText, failText) {
    setMessage(null);
    const response = await fetch('/api/hr/billing', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorOf(json) || failText);
    await load();
    setMessage({ type: 'success', text: okText });
  }

  async function submitInvoice(event) {
    event.preventDefault();
    if (parseBillingAmount(form.amount) === null) { setMessage({ type: 'error', text: t.errors.bad_amount }); return; }
    setSaving(true);
    try { await send('POST', { type: 'invoice', ...form }, t.created, t.failSave); setForm(blankInvoice()); setShowForm(false); }
    catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  async function submitPayment(event, invoice) {
    event.preventDefault();
    if (parseBillingAmount(payForm.amount) === null) { setMessage({ type: 'error', text: t.errors.bad_amount }); return; }
    setBusyId(invoice.id);
    try { await send('POST', { type: 'payment', invoiceId: invoice.id, ...payForm }, t.paymentSaved, t.failSave); setPayingId(null); setPayForm(null); }
    catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  async function voidIt(kind, row) {
    const reason = window.prompt(kind === 'invoice' ? t.voidInvoicePrompt : t.voidPaymentPrompt, '');
    if (!reason || !reason.trim()) return;
    setBusyId(`${kind}:${row.id}`);
    try {
      await send('PATCH', kind === 'invoice' ? { type: 'void-invoice', invoiceId: row.id, reason } : { type: 'void-payment', paymentId: row.id, reason }, kind === 'invoice' ? t.invoiceVoided : t.paymentVoided, t.failAction);
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  const setField = patch => setForm(current => ({ ...current, ...patch }));
  const setPay = patch => setPayForm(current => ({ ...current, ...patch }));
  const cases = data?.cases || [];

  return <section className="hr-member-card" aria-label={t.title}>
    <div className="card-title"><h2>{t.title}</h2><button type="button" onClick={() => { setShowForm(open => !open); setMessage(null); }}>{showForm ? t.close : t.add}</button></div>
    <p className={styles.notice}>{t.lead}</p>
    {message && <p className={message.type === 'error' ? styles.error : styles.success} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}

    {data && <div className={styles.summary}>
      {[['invoiced', summary.invoiced, t.unitCount(summary.count)], ['received', summary.received, ''], ['outstanding', summary.outstanding, ''], ['overdue', summary.overdueAmount, t.unitCount(summary.overdueCount)]].map(([key, amount, sub]) =>
        <div key={key} className={`${styles.stat}${key === 'overdue' && summary.overdueCount ? ` ${styles.statWarn}` : ''}`}><span>{t.summary[key]}</span><strong>{formatMoney(amount)}</strong>{sub && <small>{sub}</small>}</div>)}
    </div>}

    {admin && <section className={styles.caseFees} aria-label={t.caseFees.title}>
      <div className={styles.caseFeesHead}><h3>{t.caseFees.title}</h3><p>{t.caseFees.lead}</p></div>
      {caseFeesError && <p className={styles.error} role="alert">{caseFeesError}</p>}
      {caseFees.loading ? <p>{t.loading}</p> : !caseFees.cases.length ? <p className={styles.muted}>{t.caseFees.none}</p> : <>
        <label className={styles.caseFeesPicker}>{t.caseFees.hiredCase}
          <select value={caseFees.selectedId} onChange={event => setCaseFees(prev => ({ ...prev, selectedId: event.target.value }))}>
            {caseFees.cases.map(item => <option key={item.id} value={item.id}>{[item.case_number, item.worker_name, item.employer_name].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>
        {caseFees.selectedId && <HrCaseFees caseId={caseFees.selectedId}/>}
      </>}
    </section>}

    {showForm && <form className={styles.form} onSubmit={submitInvoice}>
      <label className={`${styles.field} ${styles.wide}`}>{t.case}
        <select value={form.caseId} onChange={event => setField({ caseId: event.target.value })} required>
          <option value="">{cases.length ? t.chooseCase : t.noCases}</option>
          {cases.map(item => <option key={item.id} value={item.id}>{[item.case_number, item.worker_name, item.employer_name].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>
      <label className={styles.field}>{t.payer}<select value={form.payer} onChange={event => setField({ payer: event.target.value })}>{BILLING_PAYERS.map(key => <option key={key} value={key}>{t.payers[key]}</option>)}</select></label>
      <label className={styles.field}>{t.feeType}<select value={form.feeType} onChange={event => setField({ feeType: event.target.value })}>{BILLING_FEE_TYPES.map(key => <option key={key} value={key}>{t.feeTypes[key]}</option>)}</select></label>
      <label className={styles.field}>{t.amount}<input type="number" inputMode="numeric" min="1" max="10000000" step="1" value={form.amount} onChange={event => setField({ amount: event.target.value })} required /></label>
      <label className={styles.field}>{t.dueDate}<input type="date" value={form.dueDate} onChange={event => setField({ dueDate: event.target.value })} /></label>
      <label className={`${styles.field} ${styles.wide}`}>{t.description}<input type="text" maxLength={200} value={form.description} onChange={event => setField({ description: event.target.value })} /></label>
      <div className={`${styles.formActions} ${styles.wide}`}><button type="submit" disabled={saving}>{saving ? t.saving : t.save}</button></div>
    </form>}

    <label className={styles.searchBox}><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t.search} aria-label={t.search} />{search && <button type="button" onClick={() => setSearch('')} aria-label={t.clearSearch}><X size={14} /></button>}</label>

    <div className={styles.filters} role="tablist" aria-label={t.title}>
      {Object.keys(t.filters).map(key => <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? styles.filterActive : styles.filter} onClick={() => setFilter(key)}>{t.filters[key]}</button>)}
    </div>

    {!data ? <p>{t.loading}</p> : !visible.length ? <p>{t.none}</p> : <ul className={styles.list}>
      {visible.map(invoice => {
        const status = invoiceStatus(invoice);
        const overdue = isInvoiceOverdue(invoice, today);
        const balance = invoiceBalance(invoice);
        const open = payingId === invoice.id;
        return <li key={invoice.id} className={`${styles.item}${status === 'void' ? ` ${styles.itemVoid}` : ''}`}>
          <div className={styles.itemHead}>
            <div className={styles.itemMain}>
              <strong>{invoice.invoice_number || `#${invoice.id}`}<span className={`${styles.badge} ${styles[`badge_${status}`]}`}>{t.statuses[status]}</span>{overdue && <span className={`${styles.badge} ${styles.badge_overdue}`}>{t.overdueTag}</span>}</strong>
              <small>{invoice.case_label || '—'}</small>
              <small>{t.payers[invoice.payer] || invoice.payer} · {t.feeTypes[invoice.fee_type] || invoice.fee_type}{invoice.description ? ` · ${invoice.description}` : ''}</small>
              <small>{t.due}: {invoice.due_date || '—'}{invoice.agency_name ? ` · ${t.agency}: ${invoice.agency_name}` : ''}{invoice.created_by ? ` · ${t.createdBy}: ${invoice.created_by}` : ''}</small>
              {status === 'void' && invoice.void_reason && <small>{t.reason}: {invoice.void_reason}</small>}
            </div>
            <div className={styles.amounts}>
              <strong>{formatMoney(invoice.amount)}</strong>
              {status !== 'void' && <><small>{t.paid}: {formatMoney(invoice.paid_amount)}</small><small>{t.balance}: {formatMoney(balance)}</small></>}
            </div>
            {status !== 'void' && <div className={styles.actions}>
              {balance > 0 && <button type="button" className={styles.smallButton} onClick={() => { if (open) { setPayingId(null); setPayForm(null); } else { setPayingId(invoice.id); setPayForm(blankPayment(invoice)); } setMessage(null); }}>{t.recordPayment}</button>}
              {Number(invoice.paid_amount) === 0 && <button type="button" className={`${styles.smallButton} ${styles.danger}`} disabled={busyId === `invoice:${invoice.id}`} onClick={() => void voidIt('invoice', invoice)}>{t.voidInvoice}</button>}
            </div>}
          </div>
          {open && payForm && <form className={styles.payForm} onSubmit={event => submitPayment(event, invoice)}>
            <label className={styles.field}>{t.amount}<input type="number" inputMode="numeric" min="1" max={balance} step="1" value={payForm.amount} onChange={event => setPay({ amount: event.target.value })} required /></label>
            <label className={styles.field}>{t.paidOn}<input type="date" max={today} value={payForm.paidOn} onChange={event => setPay({ paidOn: event.target.value })} required /></label>
            <label className={styles.field}>{t.method}<select value={payForm.method} onChange={event => setPay({ method: event.target.value })}>{BILLING_METHODS.map(key => <option key={key} value={key}>{t.methods[key]}</option>)}</select></label>
            <label className={styles.field}>{t.note}<input type="text" maxLength={300} value={payForm.note} onChange={event => setPay({ note: event.target.value })} /></label>
            <div className={styles.formActions}><button type="submit" disabled={busyId === invoice.id}>{busyId === invoice.id ? t.saving : t.savePayment}</button></div>
          </form>}
          {invoice.payments?.length > 0 && <div className={styles.payments}>
            <small className={styles.paymentsTitle}>{t.payments}</small>
            <ul>{invoice.payments.map(payment => <li key={payment.id} className={payment.voided_at ? styles.paymentVoid : undefined}>
              <span>{payment.paid_on} · {formatMoney(payment.amount)} · {t.methods[payment.method] || payment.method}{payment.note ? ` · ${payment.note}` : ''}{payment.recorded_by ? ` · ${payment.recorded_by}` : ''}</span>
              {payment.voided_at ? <em>{t.voidedPayment}{payment.void_reason ? ` (${payment.void_reason})` : ''}</em>
                : status !== 'void' && <button type="button" className={`${styles.smallButton} ${styles.danger}`} disabled={busyId === `payment:${payment.id}`} onClick={() => void voidIt('payment', payment)}>{t.voidPayment}</button>}
            </li>)}</ul>
          </div>}
        </li>;
      })}
    </ul>}
  </section>;
}

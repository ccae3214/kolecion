"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { CASE_FEE_LABELS, CASE_FEE_TYPES, currencyForFeeType, defaultAmountFor, formatFeeAmount, summarizeFees } from '@/lib/hr-case-fees';
import styles from './HrCaseFees.module.css';

// 案件費用（僅系統管理員，放在「費用與請款」，只處理已錄用案件）。工人與雇主頁面不會載入這個元件，API 也只回應管理員。
const COPY = {
  zh: {
    title: '案件費用', lead: '只有系統管理員看得到，工人與雇主頁面不會顯示。費用不能刪除，填錯請使用「作廢」。', loading: '讀取中…', failRead: '無法讀取案件費用。', failSave: '儲存失敗',
    plan: '依職類建立預設費用', add: '新增費用', cancel: '取消', save: '新增', none: '尚未記錄任何費用。',
    summary: { total: '應收合計', paid: '已收', outstanding: '未收' }, employer: '雇主支付', worker: '工人支付',
    feeType: '費用項目', amount: '金額', note: '備註（選填）', paidOn: '收款日',
    paid: '已收', unpaid: '未收', markPaid: '標為已收', markUnpaid: '改回未收', edit: '改金額', voidAction: '作廢', voided: '已作廢', reason: '原因',
    promptAmount: '請輸入新的金額：', voidPrompt: '請輸入作廢這筆費用的原因（紀錄仍會保留）：', planDone: n => n ? `已建立 ${n} 筆預設費用。` : '預設費用都已建立。',
    labels: CASE_FEE_LABELS.zh, payers: { employer: '雇主', worker: '工人' },
  },
  en: {
    title: 'Case fees', lead: 'Visible to system admins only. Never shown on worker or employer pages. Fees cannot be deleted; use “Void” if something was entered by mistake.', loading: 'Loading…', failRead: 'Could not load case fees.', failSave: 'Save failed',
    plan: 'Create default fees for this job type', add: 'Add fee', cancel: 'Cancel', save: 'Add', none: 'No fees recorded yet.',
    summary: { total: 'Total due', paid: 'Received', outstanding: 'Outstanding' }, employer: 'Paid by employer', worker: 'Paid by worker',
    feeType: 'Fee type', amount: 'Amount', note: 'Note (optional)', paidOn: 'Paid on',
    paid: 'Paid', unpaid: 'Unpaid', markPaid: 'Mark paid', markUnpaid: 'Mark unpaid', edit: 'Edit amount', voidAction: 'Void', voided: 'Voided', reason: 'Reason',
    promptAmount: 'Enter the new amount:', voidPrompt: 'Enter the reason for voiding this fee (the record is kept):', planDone: n => n ? `Created ${n} default fee(s).` : 'Default fees already exist.',
    labels: CASE_FEE_LABELS.en, payers: { employer: 'Employer', worker: 'Worker' },
  },
};

export default function HrCaseFees({ caseId }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [state, setState] = useState({ loading: true, fees: [], jobType: '' });
  const [message, setMessage] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ feeType: 'certification_fee', amount: '', note: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/case-fees?caseId=${encodeURIComponent(caseId)}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error('read');
      setState({ loading: false, fees: body.fees || [], jobType: body.jobType || '' });
    } catch { setState(prev => ({ ...prev, loading: false })); setMessage({ type: 'error', text: t.failRead }); }
  }, [caseId, t.failRead]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載或案件變更時載入費用
  useEffect(() => { setState({ loading: true, fees: [], jobType: '' }); load(); }, [load]);

  async function send(method, payload, url = '/api/hr/case-fees') {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage({ type: 'error', text: body.error || t.failSave }); return null; }
      await load();
      return body;
    } catch { setMessage({ type: 'error', text: t.failSave }); return null; } finally { setBusy(false); }
  }

  const summary = summarizeFees(state.fees);
  const pickType = feeType => { const amount = defaultAmountFor(feeType, state.jobType); setForm(prev => ({ ...prev, feeType, amount: amount ? String(amount) : '' })); };
  const openAdd = () => { const amount = defaultAmountFor('certification_fee', state.jobType); setForm({ feeType: 'certification_fee', amount: amount ? String(amount) : '', note: '' }); setAdding(true); };
  const submitAdd = async event => {
    event.preventDefault();
    if (await send('POST', { caseId, feeType: form.feeType, amount: form.amount, note: form.note })) setAdding(false);
  };
  const runPlan = async () => { const body = await send('POST', { caseId, plan: true }); if (body) setMessage({ type: 'success', text: t.planDone(body.created) }); };
  const editAmount = fee => { const value = window.prompt(t.promptAmount, String(fee.amount)); if (value !== null && value.trim()) send('PATCH', { id: fee.id, amount: value }); };
  const voidFee = fee => { const reason = window.prompt(t.voidPrompt, ''); if (reason && reason.trim()) send('PATCH', { type: 'void-fee', id: fee.id, reason }); };

  return <section className={styles.wrap} aria-label={t.title}>
    <div className={styles.head}><div><h3>{t.title}</h3><p>{t.lead}</p></div>
      <div className={styles.actions}><button type="button" className={styles.btn} disabled={busy} onClick={runPlan}>{t.plan}</button><button type="button" className={styles.btnPrimary} disabled={busy} onClick={openAdd}>{t.add}</button></div></div>
    {message && <p className={message.type === 'error' ? styles.error : styles.success} role="status">{message.text}</p>}
    {state.loading ? <p className={styles.muted}>{t.loading}</p> : <>
      <div className={styles.stats}>
        {['TWD','PHP'].map(cur => {
          const b = summary.byCurrency?.[cur] || { total: 0, paid: 0, outstanding: 0 };
          if (!b.total && !b.paid && !b.outstanding) return null;
          const fmt = n => cur === 'TWD' ? `NT$${Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2})}` : `₱${Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2})}`;
          return <div key={cur} className={styles.statCurrency}>
            <div><span>{t.summary.total} ({cur})</span><strong>{fmt(b.total)}</strong></div>
            <div><span>{t.summary.paid}</span><strong>{fmt(b.paid)}</strong></div>
            <div><span>{t.summary.outstanding}</span><strong>{fmt(b.outstanding)}</strong></div>
          </div>;
        })}
      </div>
      {adding && <form className={styles.form} onSubmit={submitAdd}>
        <label>{t.feeType}<select value={form.feeType} onChange={event => pickType(event.target.value)}>{CASE_FEE_TYPES.map(type => <option key={type} value={type}>{t.labels[type]}</option>)}</select></label>
        <label>{t.amount} ({currencyForFeeType(form.feeType)})<input inputMode="decimal" value={form.amount} onChange={event => setForm(prev => ({ ...prev, amount: event.target.value }))} required/></label>
        <label className={styles.wide}>{t.note}<input maxLength={300} value={form.note} onChange={event => setForm(prev => ({ ...prev, note: event.target.value }))}/></label>
        <div className={styles.actions}><button type="button" className={styles.btn} onClick={() => setAdding(false)}>{t.cancel}</button><button type="submit" className={styles.btnPrimary} disabled={busy}>{t.save}</button></div>
      </form>}
      {state.fees.length ? <ul className={styles.list}>{state.fees.map(fee => <li key={fee.id} className={`${styles.item}${fee.voided_at ? ` ${styles.itemVoid}` : ''}`}>
        <div><strong>{t.labels[fee.fee_type] || fee.fee_type}</strong><small>{t.payers[fee.payer]}{fee.note ? ` · ${fee.note}` : ''}{fee.status === 'paid' && fee.paid_on ? ` · ${t.paidOn} ${fee.paid_on}` : ''}{fee.voided_at && fee.void_reason ? ` · ${t.reason}: ${fee.void_reason}` : ''}</small></div>
        <span className={styles.amount}>{formatFeeAmount(fee.amount, fee.fee_type)}</span>
        <span className={fee.voided_at ? styles.voided : fee.status === 'paid' ? styles.paid : styles.unpaid}>{fee.voided_at ? t.voided : fee.status === 'paid' ? t.paid : t.unpaid}</span>
        {!fee.voided_at && <div className={styles.rowActions}>
          <button type="button" className={styles.link} disabled={busy} onClick={() => send('PATCH', { id: fee.id, status: fee.status === 'paid' ? 'unpaid' : 'paid' })}>{fee.status === 'paid' ? t.markUnpaid : t.markPaid}</button>
          <button type="button" className={styles.link} disabled={busy} onClick={() => editAmount(fee)}>{t.edit}</button>
          <button type="button" className={`${styles.link} ${styles.linkDanger}`} disabled={busy} onClick={() => voidFee(fee)}>{t.voidAction}</button>
        </div>}</li>)}</ul> : <p className={styles.muted}>{t.none}</p>}
    </>}
  </section>;
}

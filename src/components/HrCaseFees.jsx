"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { CASE_FEE_LABELS, CASE_FEE_TYPES, currencyForFeeType, defaultAmountFor, defaultFeePlan, formatFeeAmount, formatMoney, summarizeFees } from '@/lib/hr-case-fees';
import { hrConfirm } from '@/components/HrConfirmDialog';
import styles from './HrCaseFees.module.css';
import { postJsonIdempotent } from '@/lib/hr-idempotency-client';

// 案件費用（僅系統管理員；只處理已錄用案件）。工作者與雇主頁面不會載入這個元件，API 也只回應管理員。
const COPY = {
  zh: {
    title: '案件費用', lead: '費用只給系統管理員看。費用不能刪除，填錯請使用「作廢」。', loading: '讀取中…', failRead: '無法讀取案件費用。', failSave: '儲存失敗',
    plan: '依職類建立預設費用', more: '更多操作', add: '新增費用', cancel: '取消', save: '新增', none: '尚未記錄任何費用。',
    summary: { total: '應收合計', paid: '已收', outstanding: '未收' }, employer: '雇主支付', worker: '工作者支付',
    feeType: '費用項目', amount: '金額', note: '備註（選填）', paidOn: '收款日', dueOn: '到期日', editDue: '改到期日', reconcile: '三帳對帳（訂金／案件費用／訓練繳費）', deposit: '雇主訂金', trainingPaid: '訓練繳費', doubleRecord: '中文訓練費可能雙記：案件費用與訓練繳費都有紀錄，請業務確認是否同一筆（系統不自動合併）。', noDeposit: '尚無訂金紀錄', noTraining: '尚無訓練繳費紀錄',
    paid: '已收', unpaid: '未收', markPaid: '標為已收', markUnpaid: '改回未收', edit: '改金額', voidAction: '作廢', voided: '已作廢', reason: '原因',
    editTitle: '修改金額', voidTitle: '作廢原因（紀錄仍會保留）', saveEdit: '儲存',
    planMismatch: types => `目前職類的預設費用缺：${types.join('、')}`, planFix: '補齊缺項',
    batch: '批次收款', batchPaidAll: '全部標為已收', batchPaidOn: '套用收款日', batchDone: n => `已更新 ${n} 筆費用的收款狀態。`,
    batchPaidAllConfirm: (n, paid) => `確定把這個案件未收的 ${n} 筆費用全部標為已收？已收款的 ${paid} 筆不會被改動。`,
    batchPaidOnConfirm: (n, date) => `確定把這個案件未收的 ${n} 筆費用標為已收，收款日套用 ${date}？已收款的收款日不會被覆寫。`,
    markPaidConfirm: (label, amount) => `確定把「${label}」${amount} 標為已收？`,
    markUnpaidConfirm: (label, amount) => `確定把「${label}」${amount} 改回未收？收款日會被清除。`,
    editAmountConfirm: (label, from, to) => `確定把「${label}」金額從 ${from} 改為 ${to}？`,
    payerShare: '分攤',
    recheckDue: '此案件已排複檢，請收取複檢費 ₱2,000。', addRecheck: '新增複檢費', recheckAdded: '已新增複檢費 ₱2,000。',
    planDone: n => n ? `已建立 ${n} 筆預設費用。` : '預設費用都已建立。',
    labels: CASE_FEE_LABELS.zh, payers: { employer: '雇主', worker: '工作者' },
  },
  en: {
    title: 'Case fees', lead: 'Admins manage all fees; each payer (employer/worker) can view only their own fees and due dates. Fees cannot be deleted; use “Void” if something was entered by mistake.', loading: 'Loading…', failRead: 'Could not load case fees.', failSave: 'Save failed',
    plan: 'Create default fees for this job type', more: 'More actions', add: 'Add fee', cancel: 'Cancel', save: 'Add', none: 'No fees recorded yet.',
    summary: { total: 'Total due', paid: 'Received', outstanding: 'Outstanding' }, employer: 'Paid by employer', worker: 'Paid by worker',
    feeType: 'Fee type', amount: 'Amount', note: 'Note (optional)', paidOn: 'Paid on', dueOn: 'Due date', editDue: 'Edit due date', reconcile: 'Three-account reconciliation (deposit / case fees / training)', deposit: 'Employer deposit', trainingPaid: 'Training payment', doubleRecord: 'Chinese training fee may be double-recorded: both case fees and training payments have records. Please confirm whether they are the same payment (the system does not merge them automatically).', noDeposit: 'No deposit record', noTraining: 'No training payment record',
    paid: 'Paid', unpaid: 'Unpaid', markPaid: 'Mark paid', markUnpaid: 'Mark unpaid', edit: 'Edit amount', voidAction: 'Void', voided: 'Voided', reason: 'Reason',
    editTitle: 'Edit amount', voidTitle: 'Reason for voiding (the record is kept)', saveEdit: 'Save',
    planMismatch: types => `Missing default fees for this job type: ${types.join(', ')}`, planFix: 'Add missing fees',
    batch: 'Batch receipt', batchPaidAll: 'Mark all paid', batchPaidOn: 'Apply paid date', batchDone: n => `Updated payment status for ${n} fee(s).`,
    batchPaidAllConfirm: (n, paid) => `Mark all ${n} unpaid fee(s) on this case as paid? The ${paid} already-paid fee(s) will not be changed.`,
    batchPaidOnConfirm: (n, date) => `Mark the ${n} unpaid fee(s) on this case as paid with paid date ${date}? Paid dates already recorded will not be overwritten.`,
    markPaidConfirm: (label, amount) => `Mark “${label}” (${amount}) as paid?`,
    markUnpaidConfirm: (label, amount) => `Mark “${label}” (${amount}) as unpaid again? Its paid date will be cleared.`,
    editAmountConfirm: (label, from, to) => `Change the amount of “${label}” from ${from} to ${to}?`,
    payerShare: 'Share',
    recheckDue: 'A recheck was scheduled for this case. Collect the ₱2,000 recheck fee.', addRecheck: 'Add recheck fee', recheckAdded: 'Added the ₱2,000 recheck fee.',
    planDone: n => n ? `Created ${n} default fee(s).` : 'Default fees already exist.',
    labels: CASE_FEE_LABELS.en, payers: { employer: 'Employer', worker: 'Worker' },
  },
  tl: {
    title: 'Mga bayarin sa kaso', lead: 'Mga admin ang namamahala ng lahat; ang bawat magbabayad (employer/manggagawa) ay nakakakita lang ng sariling bayarin at takdang petsa. Hindi maaaring burahin ang bayarin; gamitin ang “I-void” kung may maling naitala.', loading: 'Naglo-load…', failRead: 'Hindi ma-load ang mga bayarin sa kaso.', failSave: 'Hindi na-save',
    plan: 'Gumawa ng default na bayarin para sa uri ng trabaho', more: 'Iba pang aksyon', add: 'Magdagdag ng bayarin', cancel: 'Kanselahin', save: 'Idagdag', none: 'Wala pang naitalang bayarin.',
    summary: { total: 'Kabuuang dapat bayaran', paid: 'Natanggap na', outstanding: 'Hindi pa bayad' }, employer: 'Binayaran ng employer', worker: 'Binayaran ng manggagawa',
    feeType: 'Uri ng bayarin', amount: 'Halaga', note: 'Tala (opsyonal)', paidOn: 'Petsa ng bayad', dueOn: 'Takdang petsa', editDue: 'Baguhin ang takdang petsa', reconcile: 'Reconciliation ng tatlong account (deposito / bayarin sa kaso / training)', deposit: 'Deposito ng employer', trainingPaid: 'Bayad sa training', doubleRecord: 'Maaaring dobleng naitala ang Chinese training fee: may tala sa case fees at training payments. Pakikumpirma kung iisang bayad ito (hindi ito awtomatikong pinagsasama ng system).', noDeposit: 'Walang tala ng deposito', noTraining: 'Walang tala ng bayad sa training',
    paid: 'Bayad na', unpaid: 'Hindi pa bayad', markPaid: 'Markahang bayad na', markUnpaid: 'Markahang hindi pa bayad', edit: 'Baguhin ang halaga', voidAction: 'I-void', voided: 'Na-void na', reason: 'Dahilan',
    editTitle: 'Baguhin ang halaga', voidTitle: 'Dahilan ng pag-void (mananatili ang tala)', saveEdit: 'I-save',
    planMismatch: types => `Kulang ang default na bayarin para sa uri ng trabahong ito: ${types.join(', ')}`, planFix: 'Idagdag ang kulang',
    batch: 'Batch na resibo', batchPaidAll: 'Markahan lahat na bayad na', batchPaidOn: 'Ilapat ang petsa ng bayad', batchDone: n => `Na-update ang status ng bayad ng ${n} bayarin.`,
    batchPaidAllConfirm: (n, paid) => `Markahan ang lahat ng ${n} hindi pa bayad na bayarin sa kasong ito bilang bayad na? Hindi babaguhin ang ${paid} bayad na.`,
    batchPaidOnConfirm: (n, date) => `Markahan ang ${n} hindi pa bayad na bayarin sa kasong ito bilang bayad na, petsa ng bayad ${date}? Hindi papalitan ang mga naitalang petsa ng bayad.`,
    markPaidConfirm: (label, amount) => `Markahan ang “${label}” (${amount}) bilang bayad na?`,
    markUnpaidConfirm: (label, amount) => `Markahan muli ang “${label}” (${amount}) bilang hindi pa bayad? Buburahin ang petsa ng bayad nito.`,
    editAmountConfirm: (label, from, to) => `Baguhin ang halaga ng “${label}” mula ${from} tungo sa ${to}?`,
    payerShare: 'bahagi',
    recheckDue: 'May naka-iskedyul na recheck para sa kasong ito. Singilin ang ₱2,000 recheck fee.', addRecheck: 'Idagdag ang recheck fee', recheckAdded: 'Naidagdag ang ₱2,000 recheck fee.',
    planDone: n => n ? `Nakagawa ng ${n} default na bayarin.` : 'May default na bayarin na.',
    labels: CASE_FEE_LABELS.en, payers: { employer: 'Employer', worker: 'Manggagawa' },
  },
};

export default function HrCaseFees({ caseId }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [state, setState] = useState({ loading: true, fees: [], jobType: '', medicalStatus: '' });
  const [message, setMessage] = useState(null);
  const [adding, setAdding] = useState(false);
  const [editor, setEditor] = useState(null);
  const [batchDate, setBatchDate] = useState('');
  const [form, setForm] = useState({ feeType: 'certification_fee', amount: '', note: '', dueOn: '' });
  const [reconcile, setReconcile] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/case-fees?caseId=${encodeURIComponent(caseId)}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error('read');
      setState({ loading: false, fees: body.fees || [], jobType: body.jobType || '', medicalStatus: body.medicalStatus || '' });
      const rec = await fetch(`/api/hr/case-fees?reconcile=${encodeURIComponent(caseId)}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null);
      setReconcile(rec && !rec.error ? rec : null);
    } catch { setState(prev => ({ ...prev, loading: false })); setMessage({ type: 'error', text: t.failRead }); }
  }, [caseId, t.failRead]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載或案件變更時載入費用
  useEffect(() => { setState({ loading: true, fees: [], jobType: '', medicalStatus: '' }); setEditor(null); load(); }, [load]);

  async function send(method, payload, url = '/api/hr/case-fees') {
    setBusy(true); setMessage(null);
    try {
      const response = method === 'POST' && payload ? await postJsonIdempotent(url, payload) : await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage({ type: 'error', text: body.error || t.failSave }); return null; }
      await load();
      return body;
    } catch { setMessage({ type: 'error', text: t.failSave }); return null; } finally { setBusy(false); }
  }

  const summary = summarizeFees(state.fees);
  const pickType = feeType => { const amount = defaultAmountFor(feeType, state.jobType); setForm(prev => ({ ...prev, feeType, amount: amount ? String(amount) : '' })); };
  const openAdd = () => {
    const firstType = defaultFeePlan(state.jobType)[0]?.feeType || 'certification_fee';
    const amount = defaultAmountFor(firstType, state.jobType);
    setForm({ feeType: firstType, amount: amount ? String(amount) : '', note: '', dueOn: '' });
    setAdding(true);
  };
  const submitAdd = async event => {
    event.preventDefault();
    if (await send('POST', { caseId, feeType: form.feeType, amount: form.amount, note: form.note, dueOn: form.dueOn || null })) setAdding(false);
  };
  const runPlan = async () => { const body = await send('POST', { caseId, plan: true }); if (body) setMessage({ type: 'success', text: t.planDone(body.created) }); };
  const addRecheckFee = async () => {
    const body = await send('POST', { caseId, feeType: 'medical_recheck', amount: defaultAmountFor('medical_recheck', state.jobType) });
    if (body) setMessage({ type: 'success', text: t.recheckAdded });
  };

  const submitEditor = async event => {
    event.preventDefault();
    if (!editor || (editor.mode !== 'due' && !editor.value.trim())) return;
    if (editor.mode === 'amount') {
      const fee = state.fees.find(item => item.id === editor.id);
      const label = fee ? (t.labels[fee.fee_type] || fee.fee_type) : '';
      const from = fee ? formatFeeAmount(fee.amount, fee.fee_type) : '';
      const to = fee ? formatFeeAmount(Number(editor.value.replace(/[,\s]/g, '')) || 0, fee.fee_type) : editor.value;
      if (!(await hrConfirm(t.editAmountConfirm(label, from, to), { lang, confirmLabel: t.saveEdit, danger: false }))) return;
    }
    const payload = editor.mode === 'amount' ? { id: editor.id, amount: editor.value } : editor.mode === 'due' ? { id: editor.id, dueOn: editor.value || null } : { type: 'void-fee', id: editor.id, reason: editor.value };
    if (await send('PATCH', payload)) setEditor(null);
  };
  const runBatch = async payload => {
    const body = await send('PATCH', { type: 'batch', caseId, ...payload });
    if (body) setMessage({ type: 'success', text: t.batchDone(body.updated) });
  };
  // 費用防呆（第三輪第 6 項）：標收／改金額先確認，寫明筆數與範圍。
  const confirmAction = (message, confirmLabel) => hrConfirm(message, { lang, confirmLabel, danger: false });
  const paidCount = () => activeFees.filter(fee => fee.status === 'paid').length;
  const runBatchAllPaid = async () => {
    if (!unpaidFees.length) return;
    if (!(await confirmAction(t.batchPaidAllConfirm(unpaidFees.length, paidCount()), t.batchPaidAll))) return;
    await runBatch({ status: 'paid', ids: unpaidFees.map(fee => fee.id) });
  };
  const runBatchPaidOn = async () => {
    if (!batchDate || !unpaidFees.length) return;
    if (!(await confirmAction(t.batchPaidOnConfirm(unpaidFees.length, batchDate), t.batchPaidOn))) return;
    // 只套未收：已收款的收款日不覆寫（伺服器端也會再擋一次）。
    await runBatch({ status: 'paid', paidOn: batchDate, ids: unpaidFees.map(fee => fee.id) });
  };
  const togglePaid = async fee => {
    const label = t.labels[fee.fee_type] || fee.fee_type;
    const amount = formatFeeAmount(fee.amount, fee.fee_type);
    const toPaid = fee.status !== 'paid';
    const message = toPaid ? t.markPaidConfirm(label, amount) : t.markUnpaidConfirm(label, amount);
    if (!(await confirmAction(message, toPaid ? t.markPaid : t.markUnpaid))) return;
    await send('PATCH', { id: fee.id, status: toPaid ? 'paid' : 'unpaid' });
  };

  const activeFees = state.fees.filter(fee => !fee.voided_at);
  const unpaidFees = activeFees.filter(fee => fee.status !== 'paid');
  const missing = defaultFeePlan(state.jobType).filter(plan => !activeFees.some(fee => fee.fee_type === plan.feeType));

  return <section className={styles.wrap} aria-label={t.title}>
    <div className={styles.head}><div><h3>{t.title}</h3><p>{t.lead}</p></div>
      <div className={styles.actions}>
        <details className={styles.more}>
          <summary className={styles.btn}>{t.more}</summary>
          <div className={styles.morePanel}><button type="button" className={styles.btn} disabled={busy} onClick={runPlan}>{t.plan}</button></div>
        </details>
        <button type="button" className={styles.btnPrimary} disabled={busy} onClick={openAdd}>{t.add}</button>
      </div></div>
    {message && <p className={message.type === 'error' ? styles.error : styles.success} role="status">{message.text}</p>}
    {state.loading ? <p className={styles.muted}>{t.loading}</p> : <>
      {missing.length > 0 && <div className={styles.notice}>
        <span>{t.planMismatch(missing.map(plan => t.labels[plan.feeType] || plan.feeType))}</span>
        <button type="button" className={styles.btn} disabled={busy} onClick={runPlan}>{t.planFix}</button>
      </div>}
      {state.medicalStatus === 'retest' && !activeFees.some(fee => fee.fee_type === 'medical_recheck') && <div className={styles.notice}>
        <span>{t.recheckDue}</span>
        <button type="button" className={styles.btn} disabled={busy} onClick={addRecheckFee}>{t.addRecheck}</button>
      </div>}
      <div className={styles.stats}>
        {['TWD','PHP'].map(cur => {
          const b = summary.byCurrency?.[cur] || { total: 0, paid: 0, outstanding: 0 };
          if (!b.total && !b.paid && !b.outstanding) return null;
          const fmt = n => formatMoney(n, cur);
          return <div key={cur} className={styles.statCurrency}>
            <div><span>{t.summary.total} ({cur})</span><strong>{fmt(b.total)}</strong></div>
            <div><span>{t.summary.paid}</span><strong>{fmt(b.paid)}</strong></div>
            <div><span>{t.summary.outstanding}</span><strong>{fmt(b.outstanding)}</strong></div>
          </div>;
        })}
      </div>
      {['employer', 'worker'].map(payer => {
        const shares = ['TWD', 'PHP'].map(cur => ({ cur, bucket: summary.byPayerCurrency?.[payer]?.[cur] }))
          .filter(({ bucket }) => bucket && (bucket.total || bucket.paid || bucket.outstanding));
        if (!shares.length) return null;
        return <p key={payer} className={styles.payerShare}>
          <strong>{t.payers[payer]}{t.payerShare}</strong>
          {shares.map(({ cur, bucket }) => <span key={cur}>{t.summary.total} {formatMoney(bucket.total, cur)} · {t.summary.paid} {formatMoney(bucket.paid, cur)} · {t.summary.outstanding} {formatMoney(bucket.outstanding, cur)}</span>)}
        </p>;
      })}
      {activeFees.length > 0 && <div className={styles.batch}>
        <strong>{t.batch}</strong>
        <button type="button" className={styles.btn} disabled={busy || !unpaidFees.length} onClick={runBatchAllPaid}>{t.batchPaidAll}</button>
        <label>{t.paidOn}<input type="date" value={batchDate} onChange={event => setBatchDate(event.target.value)}/></label>
        <button type="button" className={styles.btn} disabled={busy || !batchDate || !unpaidFees.length} onClick={runBatchPaidOn}>{t.batchPaidOn}</button>
      </div>}
      {adding && <form className={styles.form} onSubmit={submitAdd}>
        <label>{t.feeType}<select value={form.feeType} onChange={event => pickType(event.target.value)}>{CASE_FEE_TYPES.map(type => <option key={type} value={type}>{t.labels[type]}</option>)}</select></label>
        <label>{t.amount} ({currencyForFeeType(form.feeType)})<input inputMode="decimal" value={form.amount} onChange={event => setForm(prev => ({ ...prev, amount: event.target.value }))} required/></label>
        <label>{t.dueOn}<input type="date" value={form.dueOn} onChange={event => setForm(prev => ({ ...prev, dueOn: event.target.value }))}/></label>
        <label className={styles.wide}>{t.note}<input maxLength={300} value={form.note} onChange={event => setForm(prev => ({ ...prev, note: event.target.value }))}/></label>
        <div className={styles.actions}><button type="button" className={styles.btn} onClick={() => setAdding(false)}>{t.cancel}</button><button type="submit" className={styles.btnPrimary} disabled={busy}>{t.save}</button></div>
      </form>}
      {state.fees.length ? <ul className={styles.list}>{state.fees.map(fee => <li key={fee.id} className={`${styles.item}${fee.voided_at ? ` ${styles.itemVoid}` : ''}`}>
        <div><strong>{t.labels[fee.fee_type] || fee.fee_type}</strong><small>{t.payers[fee.payer]}{fee.note ? ` · ${fee.note}` : ''}{fee.status === 'paid' && fee.paid_on ? ` · ${t.paidOn} ${fee.paid_on}` : ''}{fee.due_on ? ` · ${t.dueOn} ${fee.due_on}` : ''}{fee.voided_at && fee.void_reason ? ` · ${t.reason}: ${fee.void_reason}` : ''}</small></div>
        <span className={styles.amount}>{formatFeeAmount(fee.amount, fee.fee_type)}</span>
        <span className={fee.voided_at ? styles.voided : fee.status === 'paid' ? styles.paid : styles.unpaid}>{fee.voided_at ? t.voided : fee.status === 'paid' ? t.paid : t.unpaid}</span>
        {!fee.voided_at && <div className={styles.rowActions}>
          <button type="button" className={styles.link} disabled={busy} onClick={() => togglePaid(fee)}>{fee.status === 'paid' ? t.markUnpaid : t.markPaid}</button>
          <button type="button" className={styles.link} disabled={busy} onClick={() => setEditor({ id: fee.id, mode: 'amount', value: String(fee.amount) })}>{t.edit}</button>
          <button type="button" className={styles.link} disabled={busy} onClick={() => setEditor({ id: fee.id, mode: 'due', value: fee.due_on || '' })}>{t.editDue}</button>
          <button type="button" className={`${styles.link} ${styles.linkDanger}`} disabled={busy} onClick={() => setEditor({ id: fee.id, mode: 'void', value: '' })}>{t.voidAction}</button>
        </div>}
        {editor?.id === fee.id && <form className={styles.editor} onSubmit={submitEditor}>
          <label>{editor.mode === 'amount' ? t.editTitle : editor.mode === 'due' ? t.dueOn : t.voidTitle}
            {editor.mode === 'amount'
              ? <input inputMode="decimal" value={editor.value} onChange={event => setEditor(prev => ({ ...prev, value: event.target.value }))} required/>
              : editor.mode === 'due'
              ? <input type="date" value={editor.value} onChange={event => setEditor(prev => ({ ...prev, value: event.target.value }))}/>
              : <textarea maxLength={300} rows={2} value={editor.value} onChange={event => setEditor(prev => ({ ...prev, value: event.target.value }))} required/>}
          </label>
          <div className={styles.actions}><button type="button" className={styles.btn} onClick={() => setEditor(null)}>{t.cancel}</button><button type="submit" className={styles.btnPrimary} disabled={busy}>{t.saveEdit}</button></div>
        </form>}
      </li>)}</ul> : <p className={styles.muted}>{t.none}</p>}
      {reconcile && <div className={styles.notice} style={{ display: 'block' }}>
        <strong>{t.reconcile}</strong>
        {reconcile.possibleDoubleRecord && <p>{t.doubleRecord}</p>}
        <p>{t.deposit}：{reconcile.deposits?.length
          ? reconcile.deposits.map(row => `${formatMoney(row.deposit_amount, 'TWD')}${row.deposit_paid_at ? ` · ${t.paidOn} ${row.deposit_paid_at}` : ''}`).join('；')
          : t.noDeposit}</p>
        <p>{t.trainingPaid}：{reconcile.trainingEnrollments?.length
          ? reconcile.trainingEnrollments.map(row => `${row.class_name || row.course_name || ''} ${row.amount_paid ? formatMoney(row.amount_paid, row.payment_currency || 'PHP') : ''} (${row.payment_status})`).join('；')
          : t.noTraining}</p>
        {Object.entries(reconcile.totals || {}).map(([cur, bucket]) =>
          <p key={cur}>{cur}：{t.summary.paid} {formatMoney(bucket.paid, cur)} · {t.summary.outstanding} {formatMoney(bucket.outstanding, cur)}</p>)}
      </div>}
    </>}
  </section>;
}

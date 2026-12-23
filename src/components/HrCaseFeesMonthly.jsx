"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { CASE_FEE_LABELS, REPORT_CURRENCIES, buildMonthlyFeeCsv, filterMonthlyRowsUnpaid, formatFeeAmount, formatMoney, summarizeMonthlyRows } from '@/lib/hr-case-fees';
import styles from './HrCaseFeesMonthly.module.css';

// 每月錄用與應收費用（僅系統管理員）：依錄用日分月，列出當月已錄用的工作者與對應的各項費用。
// 認證費是新台幣、其他是菲律賓披索：合計分幣別顯示，不把兩種幣別加在一起。
const COPY = {
  zh: {
    lead: '依錄用日（案件建立日，台灣時間）分月，列出當月已錄用的工作者與對應的費用。認證費為新台幣（NT$），其他費用為菲律賓披索（₱），兩種幣別分開計算；已作廢的費用不計入。',
    month: '月份', loading: '讀取中…', failRead: '無法讀取每月費用。', none: '這個月沒有已錄用的工作者。', people: n => `${n} 人`,
    hired: '已錄用人數', totalDue: '應收', paidShort: '已收', outstandingShort: '未收', currencyName: { PHP: '菲律賓披索', TWD: '新台幣' },
    hiredOn: '錄用日', worker: '工作者', employer: '雇主／職類', fees: '費用明細', subtotal: '小計', outstanding: '未收', paidLabel: '已收', unpaidLabel: '未收',
    monthTotal: '本月合計', noFees: '尚無費用', payers: { employer: '雇主', worker: '工作者' }, labels: CASE_FEE_LABELS.zh,
    filter: '篩選', allCases: '全部案件', unpaidOnly: '只看未收', exportCsv: '匯出 CSV', openCase: '查看案件', filtered: n => `符合 ${n} 筆`,
    exportScope: (scope, n) => `CSV 與上方統計跟隨目前篩選（${scope}，${n} 筆案件）。`, payerShare: '分攤',
    errors: { forbidden: '只有系統管理員可以管理案件費用。', bad_month: '月份格式不正確，請用 YYYY-MM（例如 2026-03）。', server: '伺服器發生錯誤，請稍後再試。' },
  },
  en: {
    lead: 'Grouped by hire date (the date the case was created, Taiwan time). Lists the workers hired in the month and the fees due. The certification fee is in New Taiwan dollars (NT$) and the other fees are in Philippine pesos (₱); the two currencies are totaled separately. Voided fees are not counted.',
    month: 'Month', loading: 'Loading…', failRead: 'Could not load the monthly fees.', none: 'No workers were hired this month.', people: n => `${n} ${n === 1 ? 'worker' : 'workers'}`,
    hired: 'Workers hired', totalDue: 'Due', paidShort: 'Received', outstandingShort: 'Outstanding', currencyName: { PHP: 'Philippine pesos', TWD: 'New Taiwan dollars' },
    hiredOn: 'Hired on', worker: 'Worker', employer: 'Employer / job type', fees: 'Fees', subtotal: 'Subtotal', outstanding: 'Outstanding', paidLabel: 'Paid', unpaidLabel: 'Unpaid',
    monthTotal: 'Month total', noFees: 'No fees yet', payers: { employer: 'Employer', worker: 'Worker' }, labels: CASE_FEE_LABELS.en,
    filter: 'Filter', allCases: 'All cases', unpaidOnly: 'Outstanding only', exportCsv: 'Export CSV', openCase: 'Open case', filtered: n => `${n} matching`,
    exportScope: (scope, n) => `The CSV and the totals above follow the current filter (${scope}, ${n} case(s)).`, payerShare: 'share',
    errors: { forbidden: 'Only system administrators can manage case fees.', bad_month: 'Invalid month. Use YYYY-MM (for example 2026-03).', server: 'Something went wrong on the server. Please try again later.' },
  },
  tl: {
    lead: 'Hinati ayon sa petsa ng pagkuha (petsa ng paggawa ng kaso, oras ng Taiwan). Ipinapakita ang mga manggagawang kinuha sa buwan at ang mga bayarin. Ang certification fee ay sa New Taiwan dollar (NT$) at ang iba pang bayarin ay sa piso ng Pilipinas (₱); magkahiwalay ang kabuuan ng dalawang pera. Hindi isinasama ang mga binawing bayarin.',
    month: 'Buwan', loading: 'Naglo-load…', failRead: 'Hindi ma-load ang buwanang bayarin.', none: 'Walang manggagawang kinuha ngayong buwan.', people: n => `${n} manggagawa`,
    hired: 'Mga manggagawang kinuha', totalDue: 'Dapat bayaran', paidShort: 'Natanggap na', outstandingShort: 'Hindi pa bayad', currencyName: { PHP: 'Piso ng Pilipinas', TWD: 'New Taiwan dollar' },
    hiredOn: 'Petsa ng pagkuha', worker: 'Manggagawa', employer: 'Employer / uri ng trabaho', fees: 'Mga bayarin', subtotal: 'Subtotal', outstanding: 'Hindi pa bayad', paidLabel: 'Bayad na', unpaidLabel: 'Hindi pa bayad',
    monthTotal: 'Kabuuan ng buwan', noFees: 'Wala pang bayarin', payers: { employer: 'Employer', worker: 'Manggagawa' }, labels: CASE_FEE_LABELS.en,
    filter: 'Filter', allCases: 'Lahat ng kaso', unpaidOnly: 'Hindi pa bayad', exportCsv: 'I-export ang CSV', openCase: 'Buksan ang kaso', filtered: n => `${n} tugma`,
    exportScope: (scope, n) => `Sumusunod ang CSV at ang mga kabuuan sa itaas sa kasalukuyang filter (${scope}, ${n} kaso).`, payerShare: 'bahagi',
    errors: { forbidden: 'Mga system administrator lang ang maaaring mamahala ng mga bayarin sa kaso.', bad_month: 'Hindi tamang buwan. Gamitin ang YYYY-MM (halimbawa 2026-03).', server: 'May nangyaring error sa server. Subukan muli mamaya.' },
  },
};

// 這一組合計裡有金額的幣別（PHP 在前）；一個都沒有時至少顯示 PHP。
const activeCurrencies = byCurrency => {
  const list = REPORT_CURRENCIES.filter(currency => (byCurrency?.[currency]?.total || 0) > 0);
  return list.length ? list : [REPORT_CURRENCIES[0]];
};

function Amounts({ byCurrency, field }) {
  const currencies = REPORT_CURRENCIES.filter(currency => (byCurrency?.[currency]?.total || 0) > 0);
  if (!currencies.length) return <>—</>;
  return currencies.map(currency => <span key={currency} className={styles.stack}>{formatMoney(byCurrency[currency][field], currency)}</span>);
}

export default function HrCaseFeesMonthly({ onOpenCase }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [state, setState] = useState({ loading: true, data: null, month: '' });
  const [error, setError] = useState(null);
  const [unpaidOnly, setUnpaidOnly] = useState(false);

  const load = useCallback(async month => {
    try {
      const response = await fetch(`/api/hr/case-fees?report=monthly${month ? `&month=${encodeURIComponent(month)}` : ''}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(t.errors[json.code] || t.failRead);
      setState({ loading: false, data: json, month: json.month });
      setError(null);
    } catch (err) {
      setState(prev => ({ ...prev, loading: false }));
      setError(err.message);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- t changes by lang
  }, [lang]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch server data
  useEffect(() => { void load(''); }, [load]);

  const data = state.data;
  const months = data?.months || [];
  const options = data && !months.some(item => item.month === data.month) ? [{ month: data.month, hired: 0 }, ...months] : months;
  const visibleRows = unpaidOnly ? filterMonthlyRowsUnpaid(data?.rows) : (data?.rows || []);
  // 統計與 CSV 跟隨篩選：只看未收時，數字與匯出都只算畫面上這幾筆，不再默默匯出全月。
  const summary = data ? (unpaidOnly ? summarizeMonthlyRows(visibleRows) : data.summary) : null;
  const exportCsv = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([buildMonthlyFeeCsv({ ...data, rows: visibleRows }, t.labels)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = `case-fees-${data.month}${unpaidOnly ? '-unpaid' : ''}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    URL.revokeObjectURL(url);
  };

  return <section className={styles.wrap} aria-label={t.monthTotal}>
    <p className={styles.lead}>{t.lead}</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {state.loading ? <p className={styles.muted}>{t.loading}</p> : data && <>
      <div className={styles.toolbar}>
        <label className={styles.picker}>{t.month}
          <select value={state.month} onChange={event => { setState(prev => ({ ...prev, month: event.target.value })); void load(event.target.value); }}>
            {options.map(item => <option key={item.month} value={item.month}>{item.month}（{t.people(item.hired)}）</option>)}
          </select>
        </label>
        <label className={styles.picker}>{t.filter}
          <select value={unpaidOnly ? 'unpaid' : 'all'} onChange={event => setUnpaidOnly(event.target.value === 'unpaid')}>
            <option value="all">{t.allCases}</option><option value="unpaid">{t.unpaidOnly}</option>
          </select>
        </label>
        <button type="button" className={styles.export} onClick={exportCsv} disabled={!visibleRows.length}>{t.exportCsv}</button>
      </div>
      <p className={styles.muted}>{unpaidOnly ? `${t.filtered(visibleRows.length)} · ` : ''}{t.exportScope(unpaidOnly ? t.unpaidOnly : t.allCases, visibleRows.length)}</p>
      <div className={styles.stats}>
        <div><span>{t.hired}</span><strong>{summary.hired}</strong></div>
        {activeCurrencies(summary.byCurrency).map(currency => {
          const bucket = summary.byCurrency[currency];
          return <div key={currency}><span>{t.totalDue}（{currency} · {t.currencyName[currency]}）</span><strong>{formatMoney(bucket.total, currency)}</strong><small>{t.paidShort} {formatMoney(bucket.paid, currency)} · {t.outstandingShort} {formatMoney(bucket.outstanding, currency)}</small></div>;
        })}
      </div>
      {['employer', 'worker'].map(payer => {
        const shares = REPORT_CURRENCIES.map(currency => ({ currency, bucket: summary.byPayerCurrency?.[payer]?.[currency] }))
          .filter(({ bucket }) => bucket && (bucket.total || bucket.paid || bucket.outstanding));
        if (!shares.length) return null;
        return <p key={payer} className={styles.payerShare}>
          <strong>{t.payers[payer]} {t.payerShare}</strong>
          {shares.map(({ currency, bucket }) => <span key={currency}>{t.totalDue} {formatMoney(bucket.total, currency)} · {t.paidShort} {formatMoney(bucket.paid, currency)} · {t.outstandingShort} {formatMoney(bucket.outstanding, currency)}</span>)}
        </p>;
      })}
      {visibleRows.length ? <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead><tr><th>{t.hiredOn}</th><th>{t.worker}</th><th>{t.employer}</th><th>{t.fees}</th><th className={styles.num}>{t.subtotal}</th><th className={styles.num}>{t.outstanding}</th><th>{t.openCase}</th></tr></thead>
          <tbody>{visibleRows.map(row => <tr key={row.caseId} className={styles.row}>
            <td data-label={t.hiredOn} className={styles.dateCell}>{row.hiredOn}</td>
            <td data-label={t.worker}>{row.workerName}<small className={styles.sub}>{row.caseNumber}</small></td>
            <td data-label={t.employer}>{row.employerName}<small className={styles.sub}>{row.jobType}</small></td>
            <td data-label={t.fees} className={styles.feesCell}>{row.fees.length ? <ul className={styles.fees}>{row.fees.map(fee => <li key={fee.id}>
              <span className={styles.feeName}>{t.labels[fee.feeType] || fee.feeType} <small className={styles.sub}>{t.payers[fee.payer]}</small></span>
              <span className={styles.amount}>{formatFeeAmount(fee.amount, fee.feeType)}</span>
              <span className={fee.status === 'paid' ? styles.paid : styles.unpaid}>{fee.status === 'paid' ? t.paidLabel : t.unpaidLabel}</span>
            </li>)}</ul> : <span className={styles.muted}>{t.noFees}</span>}</td>
            <td data-label={t.subtotal} className={styles.num}><Amounts byCurrency={row.byCurrency} field="total"/></td>
            <td data-label={t.outstanding} className={styles.num}><Amounts byCurrency={row.byCurrency} field="outstanding"/></td>
            <td data-label={t.openCase}><button type="button" className={styles.openCase} onClick={() => onOpenCase?.(row)}>{t.openCase}</button></td>
          </tr>)}</tbody>
          <tfoot><tr className={styles.totalRow}><td colSpan={4} className={styles.totalLabel}>{t.monthTotal}（{t.people(summary.hired)}）</td><td data-label={t.subtotal} className={styles.num}><Amounts byCurrency={summary.byCurrency} field="total"/></td><td data-label={t.outstanding} className={styles.num}><Amounts byCurrency={summary.byCurrency} field="outstanding"/></td><td/></tr></tfoot>
        </table>
      </div> : <p className={styles.muted}>{t.none}</p>}
    </>}
  </section>;
}

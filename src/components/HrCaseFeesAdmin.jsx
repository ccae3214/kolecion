"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import HrCaseFees from '@/components/HrCaseFees';
import HrCaseFeesMonthly from '@/components/HrCaseFeesMonthly';
import styles from './HrCaseFeesAdmin.module.css';

// 案件費用：只給系統管理員使用，只處理已錄用案件。
const COPY = {
  zh: {
    title: '案件費用',
    lead: '只有系統管理員看得到。只列已錄用案件；費用可作廢保留，但不會硬刪除。',
    loading: '讀取中…',
    hiredCase: '已錄用案件',
    none: '目前沒有已錄用案件。',
    failRead: '無法讀取已錄用案件。',
    byCase: '依案件', monthly: '每月應收',
    more: '更多操作',
  },
  en: {
    title: 'Case fees',
    lead: 'Visible to system admins only. Only hired cases are listed; fees can be voided but are never hard-deleted.',
    loading: 'Loading…',
    hiredCase: 'Hired case',
    none: 'There are no hired cases yet.',
    failRead: 'Could not load hired cases.',
    byCase: 'By case', monthly: 'Monthly receivables',
    more: 'More actions',
  },
};

export default function HrCaseFeesAdmin({ admin = false }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [caseFees, setCaseFees] = useState({ loading: admin, cases: [], selectedId: '' });
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('case');

  const loadCaseFees = useCallback(async () => {
    if (!admin) return;
    try {
      const response = await fetch('/api/hr/case-fees', { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || t.failRead);
      const cases = json.cases || [];
      setCaseFees(prev => ({
        loading: false,
        cases,
        selectedId: cases.some(item => Number(item.id) === Number(prev.selectedId)) ? prev.selectedId : String(cases[0]?.id || ''),
      }));
      setError(null);
    } catch (err) {
      setCaseFees({ loading: false, cases: [], selectedId: '' });
      setError(err.message);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- t changes by lang
  }, [admin, lang]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch server data
  useEffect(() => { void loadCaseFees(); }, [loadCaseFees]);

  const openCase = row => {
    const id = String(row.caseId);
    setCaseFees(prev => ({
      ...prev,
      selectedId: id,
      cases: prev.cases.some(item => Number(item.id) === Number(id)) ? prev.cases
        : [{ id, case_number: row.caseNumber, worker_name: row.workerName, employer_name: row.employerName }, ...prev.cases],
    }));
    setError(null);
    setTab('case');
  };

  if (!admin) return null;

  return <section className="hr-member-card" aria-label={t.title}>
    <div className="card-title"><h2>{t.title}</h2></div>
    <p className={styles.notice}>{t.lead}</p>
    <div className={styles.tabs} role="tablist" aria-label={t.title}>{[['case', t.byCase], ['monthly', t.monthly]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? styles.tabActive : styles.tab} onClick={() => setTab(key)}>{label}</button>)}</div>
    {tab === 'monthly' ? <HrCaseFeesMonthly onOpenCase={openCase}/> : <>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {caseFees.loading ? <p>{t.loading}</p> : !caseFees.cases.length ? <p className={styles.muted}>{t.none}</p> : <>
      <label className={styles.caseFeesPicker}>{t.hiredCase}
        <select value={caseFees.selectedId} onChange={event => setCaseFees(prev => ({ ...prev, selectedId: event.target.value }))}>
          {caseFees.cases.map(item => <option key={item.id} value={item.id}>{[item.case_number, item.worker_name, item.employer_name].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>
      {caseFees.selectedId && <HrCaseFees caseId={caseFees.selectedId}/>}
    </>}
    </>}
  </section>;
}

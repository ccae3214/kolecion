"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import HrCaseFees from '@/components/HrCaseFees';
import styles from './HrBilling.module.css';

// 案件費用（PHP）：只給系統管理員使用，只處理已錄用案件。
const COPY = {
  zh: {
    title: '案件費用（PHP）',
    lead: '只有系統管理員看得到。只列已錄用案件；費用可作廢保留，但不會硬刪除。',
    loading: '讀取中…',
    hiredCase: '已錄用案件',
    none: '目前沒有已錄用案件。',
    failRead: '無法讀取已錄用案件。',
  },
  en: {
    title: 'Case fees (PHP)',
    lead: 'Visible to system admins only. Only hired cases are listed; fees can be voided but are never hard-deleted.',
    loading: 'Loading…',
    hiredCase: 'Hired case',
    none: 'There are no hired cases yet.',
    failRead: 'Could not load hired cases.',
  },
};

export default function HrBilling({ admin = false }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [caseFees, setCaseFees] = useState({ loading: admin, cases: [], selectedId: '' });
  const [error, setError] = useState(null);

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

  if (!admin) return null;

  return <section className="hr-member-card" aria-label={t.title}>
    <div className="card-title"><h2>{t.title}</h2></div>
    <p className={styles.notice}>{t.lead}</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {caseFees.loading ? <p>{t.loading}</p> : !caseFees.cases.length ? <p className={styles.muted}>{t.none}</p> : <>
      <label className={styles.caseFeesPicker}>{t.hiredCase}
        <select value={caseFees.selectedId} onChange={event => setCaseFees(prev => ({ ...prev, selectedId: event.target.value }))}>
          {caseFees.cases.map(item => <option key={item.id} value={item.id}>{[item.case_number, item.worker_name, item.employer_name].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>
      {caseFees.selectedId && <HrCaseFees caseId={caseFees.selectedId}/>}
    </>}
  </section>;
}

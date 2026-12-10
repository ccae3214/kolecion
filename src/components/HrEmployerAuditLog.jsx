"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import styles from './HrManagement.module.css';
import { mapLeaves, tlText } from '@/lib/language';
import { EMPLOYER_LOG_ACTOR_ROLES } from '@/lib/hr-employer-log-core';

// 管理頁的「雇主活動紀錄」：版型與「仲介與訓練中心操作紀錄」一致（同一套 panel / 表格樣式）。
// 雇主本人看的版本是 HrEmployerActivityLog（會員頁面的卡片樣式）。
export default function HrEmployerAuditLog() {
  const { lang } = useLanguage();
  const en = lang !== 'zh';
  const textBase = en ? {
    title: 'Employer activity', lead: 'What employers did in the system, and what administrators and agencies did for them, including picking, interviews and hiring on the employer’s behalf.',
    employer: 'Employer', allEmployers: 'All employers', search: 'Search', placeholder: 'Employer, person or activity',
    refresh: 'Search / refresh', more: 'Load earlier entries', loading: 'Loading…', empty: 'No matching activity.', failed: 'Unable to load activity. Please try again.',
    time: 'Time (Taiwan)', actor: 'Person', detail: 'Activity',
  } : {
    title: '雇主活動紀錄', lead: '記錄雇主在系統中的操作，以及管理者、仲介對雇主資料所做的處理（包含代雇主挑選、安排面試、錄用）。',
    employer: '雇主', allEmployers: '全部雇主', search: '搜尋', placeholder: '雇主、人員或操作內容',
    refresh: '搜尋／重新整理', more: '載入更早的紀錄', loading: '讀取中…', empty: '沒有符合條件的活動紀錄。', failed: '無法讀取活動紀錄，請稍後再試。',
    time: '時間（台灣）', actor: '操作人員', detail: '操作內容',
  };
  const t = lang === 'tl' ? mapLeaves(textBase, tlText) : textBase;
  const language = en ? 'en' : 'zh';
  const [employer, setEmployer] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState({ employer: '', q: '' });
  const [employers, setEmployers] = useState([]);
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async before => {
    const mine = ++seq.current;
    setLoading(true); setFailed(false);
    if (!before) { setRows([]); setNext(null); }
    try {
      const params = new URLSearchParams();
      if (filters.employer) params.set('employerId', filters.employer);
      if (filters.q) params.set('q', filters.q);
      if (before) params.set('before', String(before));
      const response = await fetch(`/api/hr/employer-log?${params}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('read_failed');
      const payload = await response.json();
      if (mine !== seq.current) return;
      setRows(previous => before ? [...previous, ...payload.rows] : payload.rows);
      setNext(payload.hasMore && payload.rows.length ? payload.rows[payload.rows.length - 1].id : null);
      if (payload.employers?.length) setEmployers(payload.employers);
    } catch { if (mine === seq.current) setFailed(true); }
    finally { if (mine === seq.current) setLoading(false); }
  }, [filters]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入），需在 effect 內更新 state
  useEffect(() => { void load(null); return () => { seq.current += 1; }; }, [load]);
  return <section className={styles.panel}>
    <div className={styles.panelHeader}><div><h2>{t.title}</h2><p>{t.lead}</p></div></div>
    <form className={styles.rowActions} style={{ padding: 16, flexWrap: 'wrap' }} onSubmit={event => { event.preventDefault(); setFilters({ employer, q: q.trim() }); }}>
      <label>{t.employer} <select value={employer} onChange={event => setEmployer(event.target.value)}>
        <option value="">{t.allEmployers}</option>
        {employers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>{t.search} <input value={q} maxLength={80} placeholder={t.placeholder} onChange={event => setQ(event.target.value)} /></label>
      <button type="submit" className={styles.secondaryButton} disabled={loading}>{t.refresh}</button>
    </form>
    {failed && <p role="alert" style={{ padding: 16 }}>{t.failed}</p>}
    {loading && <p role="status" style={{ padding: 16 }}>{t.loading}</p>}
    {!loading && !failed && !rows.length && <p style={{ padding: 16 }}>{t.empty}</p>}
    {!!rows.length && <div className={styles.tableWrap}><table><thead><tr><th>{t.time}</th><th>{t.employer}</th><th>{t.actor}</th><th>{t.detail}</th></tr></thead>
      <tbody>{rows.map(row => {
        const role = EMPLOYER_LOG_ACTOR_ROLES[row.actor_role] || EMPLOYER_LOG_ACTOR_ROLES.system;
        return <tr key={row.id}>
          <td>{new Date(row.created_at).toLocaleString(en ? 'en-US' : 'zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}</td>
          <td>{row.employer_name || '—'}</td>
          <td>{[row.actor_name, role[language]].filter(Boolean).join(' · ')}</td>
          <td>{(en ? row.summary_en : '') || row.summary_zh}</td>
        </tr>;
      })}</tbody></table></div>}
    {next && <button type="button" className={styles.secondaryButton} style={{ margin: 16 }} disabled={loading || failed} onClick={() => void load(next)}>{t.more}</button>}
  </section>;
}

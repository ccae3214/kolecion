"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { EMPLOYER_LOG_ACTIONS, EMPLOYER_LOG_ACTOR_ROLES } from '@/lib/hr-employer-log-core';
import styles from './HrEmployerActivityLog.module.css';
import { localeFor, copyFor } from '@/lib/language';

// 工人會員的活動紀錄。
//   self（工人本人）：只看得到自己的紀錄。
//   staff（系統管理者）：可以選工人；給 employerId 時固定看那一位。
// 誰能看由後端 /api/hr/employer-log 驗證，這裡只是決定畫面長相。
const COPY = {
  zh: {
    titleSelf: '我的活動紀錄', titleStaff: '雇主活動紀錄',
    leadSelf: '這裡記錄你在系統中做過的事（登入、建立需求單、挑選與錄用、上傳文件），以及仲介、管理者對你的資料所做的處理（包含代你挑選、安排面試），最新的在最上面。紀錄只有你自己與系統管理者看得到，無法修改或刪除。',
    leadStaff: '這裡記錄每一位雇主會員在系統中的操作，以及管理者、仲介對雇主資料所做的處理（包含代雇主挑選、安排面試、錄用），最新的在最上面。紀錄無法修改或刪除。',
    employer: '雇主', allEmployers: '全部雇主', search: '搜尋', searchPlaceholder: '輸入雇主、操作人員或內容關鍵字', apply: '搜尋', clear: '清除',
    loading: '讀取中…', empty: '目前沒有符合條件的活動紀錄。', more: '載入更多', you: '你',
    failRead: '無法讀取活動紀錄，請稍後再試。', forbidden: '你沒有權限查看這份活動紀錄。',
  },
  en: {
    titleSelf: 'My activity log', titleStaff: 'Employer activity log',
    leadSelf: 'This log lists what you did in the system (sign-ins, job orders, picking and hiring, document uploads) and what your agency or administrators did with your information, including picking workers or scheduling interviews for you. The newest entries are first. Only you and system administrators can see it, and entries cannot be edited or deleted.',
    leadStaff: 'This log records what each employer member did in the system and what administrators and agencies did for the employer, including picking workers, scheduling interviews and hiring on the employer’s behalf. The newest entries are first. Entries cannot be edited or deleted.',
    employer: 'Employer', allEmployers: 'All employers', search: 'Search', searchPlaceholder: 'Employer, person or keyword', apply: 'Search', clear: 'Clear',
    loading: 'Loading…', empty: 'No activity matches these filters.', more: 'Load more', you: 'You',
    failRead: 'Unable to load the activity log. Please try again later.', forbidden: 'You do not have permission to view this activity log.',
  },
};

const timeText = (value, lang) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(localeFor(lang), { hour12: false, timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export default function HrEmployerActivityLog({ self = false, employerId = null }) {
  const { lang } = useLanguage();
  const language = ((lang === 'zh' ? 'zh' : 'en'));
  const t = copyFor(COPY, lang);
  const [rows, setRows] = useState([]);
  const [employers, setEmployers] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState('');
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState({ employer: '', q: '' });
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const seq = useRef(0);
  const fixedEmployer = employerId ? String(employerId) : '';

  const load = useCallback(async (filters, before) => {
    const mine = ++seq.current;
    setState(before ? 'more' : 'loading');
    setError('');
    try {
      const params = new URLSearchParams();
      const target = fixedEmployer || filters.employer;
      if (!self && target) params.set('employerId', target);
      if (filters.q) params.set('q', filters.q);
      if (before) params.set('before', String(before));
      const response = await fetch(`/api/hr/employer-log?${params}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (mine !== seq.current) return;
      if (!response.ok) { setError(response.status === 403 ? t.forbidden : t.failRead); setState('error'); return; }
      setRows(prev => before ? [...prev, ...(payload.rows || [])] : (payload.rows || []));
      setEmployers(payload.employers || []);
      setHasMore(!!payload.hasMore);
      setState('ready');
    } catch {
      if (mine !== seq.current) return;
      setError(t.failRead); setState('error');
    }
  }, [self, fixedEmployer, t.failRead, t.forbidden]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { load(applied, null); }, [applied, load]);

  const submit = event => { event.preventDefault(); setApplied({ employer: selected, q: q.trim() }); };
  const clear = () => { setSelected(''); setQ(''); setApplied({ employer: '', q: '' }); };
  const last = rows[rows.length - 1];
  const showEmployerPicker = !self && !fixedEmployer;

  return <section className={styles.card} id="employer-activity-log">
    <h2>{self ? t.titleSelf : t.titleStaff}</h2>
    <p className={styles.lead}>{self ? t.leadSelf : t.leadStaff}</p>
    {!self && <form className={styles.filters} onSubmit={submit}>
      {showEmployerPicker && <label className={styles.field}>{t.employer}
        <select value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">{t.allEmployers}</option>
          {employers.map(employer => <option key={employer.id} value={employer.id}>{employer.name}</option>)}
        </select>
      </label>}
      <label className={`${styles.field} ${styles.search}`}>{t.search}
        <input value={q} maxLength={80} placeholder={t.searchPlaceholder} onChange={event => setQ(event.target.value)} />
      </label>
      <button type="submit">{t.apply}</button>
      <button type="button" onClick={clear}>{t.clear}</button>
    </form>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {state === 'loading' && <p className={styles.empty}>{t.loading}</p>}
    {state !== 'loading' && !error && rows.length === 0 && <p className={styles.empty}>{t.empty}</p>}
    {rows.length > 0 && <ul className={styles.list}>
      {rows.map(row => {
        const action = EMPLOYER_LOG_ACTIONS[row.action];
        const role = EMPLOYER_LOG_ACTOR_ROLES[row.actor_role] || EMPLOYER_LOG_ACTOR_ROLES.system;
        const mine = self && row.actor_role === 'employer';
        const actorName = mine ? t.you : row.actor_name;
        return <li key={row.id} className={styles.item}>
          <div className={styles.head}>
            {!self && row.employer_name && <strong>{row.employer_name}</strong>}
            {actorName && <span>{actorName}</span>}
            <span className={`${styles.badge} ${mine ? styles.badgeSelf : styles.badgeRole}`}>{mine ? t.you : role[language]}</span>
            {action && <span className={styles.badge}>{action[language]}</span>}
            <time dateTime={new Date(row.created_at).toISOString()}>{timeText(row.created_at, language)}</time>
          </div>
          <p className={styles.summary}>{(language === 'en' ? row.summary_en : '') || row.summary_zh}</p>
        </li>;
      })}
    </ul>}
    {hasMore && last && <div className={styles.more}><button type="button" disabled={state === 'more'} onClick={() => load(applied, last.id)}>{state === 'more' ? t.loading : t.more}</button></div>}
  </section>;
}

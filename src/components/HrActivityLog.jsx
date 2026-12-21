"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { localeFor, copyFor } from '@/lib/language';
import HrAuditChanges from './HrAuditChanges';
import styles from './HrActivityLog.module.css';

// 操作紀錄統一清單（第二輪第 14 項）：六個操作紀錄元件（仲介／雇主／工作者／訓練中心／
// 機構／系統管理員＋案件歷程）收斂成這一份。差別只在來源設定：
//   endpoint + fixedParams：打哪支 API、固定參數（權限與範圍仍由後端決定，這裡不改）
//   filters：篩選欄位設定 [{ key, param, label, type: 'select'|'search', allLabel,
//            options（固定選項）或 optionsFrom（payload 裡的選項清單欄位）, placeholder }]
//   normalize(row, language)：把該來源的列轉成共用形狀（見 hr-activity-log-shared.js）
//   staticRows：不打 API、直接列現有資料（案件歷程）
// 空狀態／載入／錯誤／載入更多文案全站一套（下方 COPY），不再各元件各寫一份。
const COPY = {
  zh: {
    search: '搜尋', apply: '搜尋', clear: '清除',
    loading: '讀取中…', more: '載入更多', refresh: '重新整理',
    emptyTitle: '尚無操作紀錄',
    emptyText: '有新的操作後會顯示在這裡；若已套用篩選，請調整或清除篩選條件。',
    failRead: '無法讀取操作紀錄，請稍後再試。',
    forbidden: '你沒有權限查看這份操作紀錄。',
    count: n => `${n} 筆`,
  },
  en: {
    search: 'Search', apply: 'Search', clear: 'Clear',
    loading: 'Loading…', more: 'Load more', refresh: 'Refresh',
    emptyTitle: 'No activity yet',
    emptyText: 'New activity will appear here. If filters are applied, adjust or clear them.',
    failRead: 'Unable to load the activity log. Please try again later.',
    forbidden: 'You do not have permission to view this activity log.',
    count: n => `${n} ${n === 1 ? 'entry' : 'entries'}`,
  },
};

const BADGE_TONES = { role: 'badgeRole', self: 'badgeSelf', admin: 'badgeAdmin', system: 'badgeSystem', warn: 'badgeWarn' };

const timeText = (value, lang) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(localeFor(lang), { hour12: false, timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export default function HrActivityLog({
  title, lead, variant = 'card', className = '', id,
  endpoint, fixedParams = {}, filters = [], normalize,
  staticRows = null, forbiddenText = '', showCount = false, refreshable = false,
}) {
  const { lang } = useLanguage();
  const language = lang === 'zh' ? 'zh' : 'en';
  const t = copyFor(COPY, lang);
  const [rows, setRows] = useState(staticRows ? staticRows : []);
  const [options, setOptions] = useState({});
  const [next, setNext] = useState(null);
  const [values, setValues] = useState(() => Object.fromEntries(filters.map(filter => [filter.key, ''])));
  const [applied, setApplied] = useState(() => Object.fromEntries(filters.map(filter => [filter.key, ''])));
  const [state, setState] = useState(staticRows ? 'ready' : 'loading');
  const [error, setError] = useState('');
  const seq = useRef(0);
  const fixedKey = JSON.stringify(fixedParams);

  const load = useCallback(async (appliedFilters, before) => {
    if (!endpoint) return;
    const mine = ++seq.current;
    setState(before ? 'more' : 'loading');
    setError('');
    try {
      const params = new URLSearchParams(JSON.parse(fixedKey));
      for (const filter of filters) {
        const value = appliedFilters[filter.key];
        if (value) params.set(filter.param, value);
      }
      if (before) params.set('before', String(before));
      const response = await fetch(`${endpoint}?${params}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (mine !== seq.current) return;
      if (!response.ok) {
        setError(response.status === 403 ? (forbiddenText || t.forbidden) : t.failRead);
        setState('error');
        return;
      }
      const page = payload.rows || [];
      setRows(prev => before ? [...prev, ...page] : page);
      setOptions(prev => {
        const merged = { ...prev };
        for (const filter of filters) {
          if (filter.optionsFrom && payload[filter.optionsFrom]?.length) merged[filter.key] = payload[filter.optionsFrom];
        }
        return merged;
      });
      setNext(payload.nextBefore ?? (payload.hasMore && page.length ? page[page.length - 1].id : null));
      setState('ready');
    } catch {
      if (mine !== seq.current) return;
      setError(t.failRead);
      setState('error');
    }
    // filters 是來源設定（掛載後不變），不列入相依避免每次 render 重抓。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, fixedKey, forbiddenText, t.failRead, t.forbidden]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入），需在 effect 內更新 state
  useEffect(() => { if (endpoint) load(applied, null); }, [applied, load, endpoint]);
  // staticRows 來源（案件歷程）跟著外層資料更新。
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步外層傳入的列
  useEffect(() => { if (staticRows) setRows(staticRows); }, [staticRows]);

  const submit = event => {
    event.preventDefault();
    setApplied(Object.fromEntries(filters.map(filter => [filter.key, filter.type === 'search' ? values[filter.key].trim() : values[filter.key]])));
  };
  const clear = () => {
    const blank = Object.fromEntries(filters.map(filter => [filter.key, '']));
    setValues(blank);
    setApplied(blank);
  };

  return <section className={`${styles[variant] || styles.card} ${className}`} id={id}>
    <div className={styles.header}>
      <div>
        <h2>{title}</h2>
        {lead && <p className={styles.lead}>{lead}</p>}
      </div>
      {(showCount || refreshable) && <div className={styles.headerActions}>
        {showCount && state !== 'loading' && !error && <span className={styles.count}>{t.count(rows.length)}</span>}
        {refreshable && <button type="button" className={styles.refresh} disabled={state === 'loading'} onClick={() => load(applied, null)}>{state === 'loading' ? t.loading : t.refresh}</button>}
      </div>}
    </div>
    <div className={styles.body}>
      {filters.length > 0 && <form className={styles.filters} onSubmit={submit}>
        {filters.map(filter => filter.type === 'search'
          ? <label key={filter.key} className={`${styles.field} ${styles.search}`}>{filter.label || t.search}
            <input value={values[filter.key]} maxLength={80} placeholder={filter.placeholder} onChange={event => setValues(prev => ({ ...prev, [filter.key]: event.target.value }))} />
          </label>
          : <label key={filter.key} className={styles.field}>{filter.label}
            <select value={values[filter.key]} onChange={event => setValues(prev => ({ ...prev, [filter.key]: event.target.value }))}>
              <option value="">{filter.allLabel}</option>
              {(filter.options || options[filter.key] || []).map(option => <option key={option.id ?? option.value} value={option.id ?? option.value}>{option.name ?? option.label}</option>)}
            </select>
          </label>)}
        <button type="submit">{t.apply}</button>
        <button type="button" onClick={clear}>{t.clear}</button>
      </form>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {state === 'loading' && <p className={styles.empty} role="status">{t.loading}</p>}
      {state !== 'loading' && !error && rows.length === 0 && <div className={styles.empty}><strong>{t.emptyTitle}</strong><p>{t.emptyText}</p>{filters.length > 0 && Object.values(applied).some(Boolean) && <button type="button" onClick={clear}>{t.clear}</button>}</div>}
      {rows.length > 0 && <ul className={styles.list}>
        {rows.map(row => {
          const entry = normalize(row, language);
          return <li key={entry.id} className={styles.item}>
            <div className={styles.head}>
              {entry.title && <strong>{entry.title}</strong>}
              {entry.actor && <span>{entry.actor}</span>}
              {(entry.badges || []).map((item, index) => <span key={index} className={`${styles.badge} ${styles[BADGE_TONES[item.tone]] || ''}`}>{item.label}</span>)}
              {entry.createdAt && <time dateTime={new Date(entry.createdAt).toISOString()}>{timeText(entry.createdAt, language)}</time>}
            </div>
            {entry.summary && <p className={styles.summary}>{entry.summary}</p>}
            {entry.meta && <p className={styles.meta}>{entry.meta}</p>}
            {entry.changes && <HrAuditChanges before={entry.changes.before} after={entry.changes.after} details={entry.changes.details} lang={language} />}
          </li>;
        })}
      </ul>}
      {next && <div className={styles.more}><button type="button" disabled={state === 'more'} onClick={() => load(applied, next)}>{state === 'more' ? t.loading : t.more}</button></div>}
    </div>
  </section>;
}

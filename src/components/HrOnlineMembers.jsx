"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor, localeFor } from '@/lib/language';
import { roleName } from '@/lib/hr-roles';
import { formatOnlineDuration } from '@/lib/hr-presence-core';
import styles from './HrActivityLog.module.css';

// 線上會員（系統管理員專用，後端 /api/hr/presence GET 驗 role='admin'）：
// 線上定義＝90 秒內有 heartbeat 的 distinct 會員，多分頁只算一人。
// 只顯示目前所在區段標籤，不顯示輸入／訊息內容或完整路徑參數。
const COPY = {
  zh: {
    title: '線上會員',
    lead: '90 秒內有活動的已登入會員（多分頁只算一人）。只顯示目前所在區段，不記錄輸入或訊息內容。',
    refresh: '重新整理', loading: '讀取中…', fail: '無法讀取線上會員，請稍後再試。',
    count: n => `目前線上 ${n} 人`,
    emptyTitle: '目前沒有線上會員', emptyBody: '會員登入並停留在頁面上時，會出現在這裡。',
    lastSeen: '最後活動',
    statsTitle: '上線時數',
    statsLead: '依 heartbeat 間隔估計（單次間隔最多計 90 秒），以台北時間切分日／週（週一至週日）／月。功能上線後才開始累計，之前沒有資料。',
    statsSince: day => `統計自 ${day} 起累計`,
    memberSearch: '搜尋會員', memberSelect: '選擇會員',
    today: '今日', thisWeek: '本週', thisMonth: '本月',
    last30: '近 30 天每日上線時數',
    statsEmpty: '尚無上線時數紀錄，會員登入停留後會開始累計。',
    statsFail: '無法讀取上線時數，請稍後再試。',
    roles: { worker: '工作者', employer: '雇主', agency: '仲介機構員工', training_center: '訓練中心', system_admin: '系統管理者', admin: '系統管理者' },
    pending: '待指派會員',
  },
  en: {
    title: 'Online members',
    lead: 'Signed-in members active within the last 90 seconds (multiple tabs count once). Only the current section is shown; no input or message content is recorded.',
    refresh: 'Refresh', loading: 'Loading…', fail: 'Unable to load online members. Please try again later.',
    count: n => `${n} online now`,
    emptyTitle: 'No members online', emptyBody: 'Members appear here while signed in and viewing a page.',
    lastSeen: 'Last active',
    statsTitle: 'Online time',
    statsLead: 'Estimated from heartbeat intervals (each interval counts at most 90 seconds), split by day / week (Mon–Sun) / month in Taipei time. Accumulation starts when this feature launched; earlier time is not recorded.',
    statsSince: day => `Accumulating since ${day}`,
    memberSearch: 'Search members', memberSelect: 'Select member',
    today: 'Today', thisWeek: 'This week', thisMonth: 'This month',
    last30: 'Daily online time, last 30 days',
    statsEmpty: 'No online-time records yet. Time starts accumulating while members stay signed in.',
    statsFail: 'Unable to load online time. Please try again later.',
    roles: { worker: 'Worker', employer: 'Employer', agency: 'Agency staff', training_center: 'Training center', system_admin: 'System admin', admin: 'System admin' },
    pending: 'Pending member',
  },
};

export default function HrOnlineMembers() {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState(false);
  const [memberKey, setMemberKey] = useState('');
  const [memberSearch, setMemberSearch] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/hr/presence', { cache: 'no-store' });
      if (!response.ok) throw new Error('presence read failed');
      setData(await response.json());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  const loadStats = useCallback(async key => {
    try {
      const suffix = key ? `?memberKey=${encodeURIComponent(key)}` : '';
      const response = await fetch(`/api/hr/presence/stats${suffix}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('presence stats read failed');
      const payload = await response.json();
      setStats(payload);
      setStatsError(false);
      if (!key && payload.selected) setMemberKey(payload.selected.memberKey);
    } catch {
      setStatsError(true);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    loadStats(memberKey);
    const timer = setInterval(() => loadStats(memberKey), 60000);
    return () => clearInterval(timer);
  }, [loadStats, memberKey]);

  const refreshAll = useCallback(() => { load(); loadStats(memberKey); }, [load, loadStats, memberKey]);

  const members = data?.members || [];
  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <div>
          <h2>{t.title}</h2>
          <p className={styles.lead}>{t.lead}</p>
        </div>
        <div className={styles.headerActions}>
          {data && <span className={styles.count}>{t.count(data.count)}</span>}
          <button type="button" className={styles.refresh} onClick={refreshAll}>{t.refresh}</button>
        </div>
      </div>
      <div className={styles.body}>
        {error && <p className={styles.error}>{t.fail}</p>}
        {!data && !error && <p className={styles.empty}>{t.loading}</p>}
        {data && members.length === 0 && (
          <div className={styles.empty}><strong>{t.emptyTitle}</strong><p>{t.emptyBody}</p></div>
        )}
        {members.length > 0 && (
          <ul className={styles.list}>
            {members.map((member, index) => (
              <li key={member.memberId ?? `${member.name}-${index}`} className={styles.item}>
                <div className={styles.head}>
                  <strong>{member.name}</strong>
                  <span className={`${styles.badge} ${styles.badgeRole}`}>
                    {t.roles[member.role] || (lang === 'zh' ? roleName(member.role) : member.role) || t.pending}
                  </span>
                  <span className={styles.badge}>
                    {lang === 'zh' ? member.activityLabelZh : member.activityLabelEn || member.activityLabelZh}
                  </span>
                  <time dateTime={member.lastSeenAt}>
                    {t.lastSeen} {new Date(member.lastSeenAt).toLocaleTimeString(localeFor(lang))}
                  </time>
                </div>
                <p className={styles.meta}>{member.activityPath}</p>
              </li>
            ))}
          </ul>
        )}

        <div className={styles.stats}>
          <h3>{t.statsTitle}</h3>
          <p className={styles.lead}>{t.statsLead}{stats?.statsSince ? ` ${t.statsSince(stats.statsSince)}` : ''}</p>
          {statsError && <p className={styles.error}>{t.statsFail}</p>}
          {!stats && !statsError && <p className={styles.empty}>{t.loading}</p>}
          {stats && stats.members.length === 0 && <p className={styles.empty}>{t.statsEmpty}</p>}
          {stats && stats.members.length > 0 && (
            <>
              <div className={styles.filters}>
                <label className={`${styles.field} ${styles.search}`}>
                  {t.memberSearch}
                  <input type="search" value={memberSearch}
                    onChange={event => setMemberSearch(event.target.value)} />
                </label>
                <label className={styles.field}>
                  {t.memberSelect}
                  <select value={memberKey} onChange={event => setMemberKey(event.target.value)}>
                    {stats.members
                      .filter(member => !memberSearch
                        || member.name.toLowerCase().includes(memberSearch.toLowerCase()))
                      .map(member => (
                        <option key={member.memberKey} value={member.memberKey}>
                          {member.name}（{t.today} {formatOnlineDuration(member.todaySeconds, lang)}）
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              {stats.selected && (
                <>
                  <div className={styles.statCards}>
                    {[[t.today, stats.selected.todaySeconds],
                      [t.thisWeek, stats.selected.weekSeconds],
                      [t.thisMonth, stats.selected.monthSeconds]].map(([label, seconds]) => (
                      <div key={label} className={styles.statCard}>
                        <span>{label}</span>
                        <strong>{formatOnlineDuration(seconds, lang)}</strong>
                      </div>
                    ))}
                  </div>
                  <h4>{t.last30}</h4>
                  <ul className={styles.dailyList}>
                    {[...stats.selected.daily].reverse().map(entry => {
                      const max = Math.max(...stats.selected.daily.map(item => item.seconds), 1);
                      return (
                        <li key={entry.day} className={styles.dailyItem}>
                          <time dateTime={entry.day}>{entry.day}</time>
                          <span className={styles.dailyBarTrack}>
                            <span className={styles.dailyBar}
                              style={{ width: `${Math.round((entry.seconds / max) * 100)}%` }} />
                          </span>
                          <span>{formatOnlineDuration(entry.seconds, lang)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

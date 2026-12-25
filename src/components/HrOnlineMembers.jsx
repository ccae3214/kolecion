"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor, localeFor } from '@/lib/language';
import { roleName } from '@/lib/hr-roles';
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
    roles: { worker: 'Worker', employer: 'Employer', agency: 'Agency staff', training_center: 'Training center', system_admin: 'System admin', admin: 'System admin' },
    pending: 'Pending member',
  },
};

export default function HrOnlineMembers() {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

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

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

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
          <button type="button" className={styles.refresh} onClick={load}>{t.refresh}</button>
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
      </div>
    </section>
  );
}

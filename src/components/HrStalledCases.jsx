"use client";

import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { stalledItems, STALL_DAYS } from '@/lib/hr-agency-stalled';
import { NEXT_STEPS_COPY } from '@/components/HrNextSteps';
import styles from './HrNextSteps.module.css';
import { copyFor } from '@/lib/language';

// 工作起點上的「卡關案件」：需求單或來台案件超過 STALL_DAYS 天沒有進度，列出來並指出下一步要聯絡誰。只是提示，不會改動任何資料。
const COPY = {
  zh: { title: '卡關案件', lead: n => `${n} 件超過 ${STALL_DAYS} 天沒有進度`, none: `目前沒有超過 ${STALL_DAYS} 天沒進度的案件。`, order: '需求', caseLabel: '案件',
    idle: n => `已 ${n} 天沒有進度`, state: '目前狀態：', contact: '要聯絡', go: '前往處理', showAll: n => `顯示全部 ${n} 件`, fewer: '只看前 5 件',
    footer: `以需求單或案件最後一次更新時間計算。` },
  en: { title: 'Stuck cases', lead: n => `${n} with no progress for over ${STALL_DAYS} days`, none: `No cases have been idle for more than ${STALL_DAYS} days.`, order: 'Request', caseLabel: 'Case',
    idle: n => `No progress for ${n} days`, state: 'Current status: ', contact: 'Contact', go: 'Go to it', showAll: n => `Show all ${n}`, fewer: 'Show the first 5',
    footer: 'Counted from the last update of the request or case.' },
};

export default function HrStalledCases({ data, onOpenTab }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const guide = copyFor(NEXT_STEPS_COPY, lang);
  const [all, setAll] = useState(false);
  const agencyType = data.role === 'agency' ? data.agencyType : null;
  if (!agencyType) return null;
  const items = stalledItems({ orders: data.jobOrders || [], assignments: data.orderAgencies || [], routes: data.orderRoutes || [], candidates: data.orderCandidates || [], cases: data.cases || [], steps: data.applicationSteps || [], agencyType });
  const shown = all ? items : items.slice(0, 5);
  return <section className={styles.card} aria-label={t.title}>
    <span className={styles.eyebrow}>{t.title}</span>
    {items.length === 0 ? <p className={styles.done}>{t.none}</p> : <>
      <p className={styles.state}><b>{t.lead(items.length)}</b></p>
      <ol className={styles.actions}>{shown.map(item => <li key={`${item.kind}-${item.id}`}>
        <span>{item.kind === 'order' ? t.order : t.caseLabel} #{item.id}{item.title ? ` · ${item.title}` : ''}{item.detail && item.kind === 'order' ? ` · ${item.detail}` : ''}</span>
        <span className={styles.state}>{t.state}<b>{guide.states[item.stateId]}</b>｜{t.idle(item.days)}</span>
        <div className={styles.chips}><small>{t.contact}</small>{[...new Set(item.actions.flatMap(action => action.with))].map(who => <b key={who}>{guide.who[who]}</b>)}
          <button type="button" className="table-action" onClick={() => onOpenTab(item.kind === 'order' ? 'matching' : 'process')}>{t.go}</button></div>
      </li>)}</ol>
      {items.length > 5 && <button type="button" className="table-action" onClick={() => setAll(value => !value)}>{all ? t.fewer : t.showAll(items.length)}</button>}
    </>}
    <p className={styles.footer}>{t.footer}</p>
  </section>;
}

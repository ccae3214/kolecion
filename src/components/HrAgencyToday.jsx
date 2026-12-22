"use client";

import { useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { agencyTodayList } from '@/lib/hr-agency-today';
import { STALL_DAYS } from '@/lib/hr-agency-stalled';
import { deadlineChainLinkLabel, deadlineChainAnchorLabel } from '@/lib/hr-tc-deadline-chain';
import { NEXT_STEPS_COPY } from '@/components/HrNextSteps';
import HrStartHelp from '@/components/HrStartHelp';
import styles from './HrAgencyToday.module.css';

// 仲介工作起點（UI 改版第 7 項）：原本疊著的卡關案件、角色工作摘要、下一步三張卡
// 合成一張「今天要處理」清單。停滯、缺件、到期、下一步待辦合成一列一事，
// 點列帶 target 定位（工作者／案件／需求單／文件篩選，第二輪第 6 項）；統計數字降為標題旁小字。成員端與管理員代入版共用這一份。
const COPY = {
  zh: {
    title: '今天要處理',
    stats: s => `相關案件 ${s.cases} · 媒合中需求 ${s.openOrders} · 面試安排中 ${s.interviews} · 未完成待辦 ${s.openTasks}`,
    empty: '今天沒有要處理的事。',
    emptyHint: '有新的需求、文件或到期事項時，會列在這裡。',
    kinds: { next: '下一步', stalled: '停滯', missing: '缺件', review: '待審文件', expiry: '到期', chat: '聊天未讀', 'deadline-chain': '期限全鏈' },
    chatUnread: (title, n) => `${title ? `${title} · ` : ''}${n} 則未讀訊息`,
    openChat: '開啟聊天',
    order: '需求', caseLabel: '案件',
    idle: n => `已 ${n} 天沒有進度（超過 ${STALL_DAYS} 天）`,
    state: '目前狀態：', contact: '要聯絡',
    missingDocs: (name, n) => `${name ? `${name} · ` : ''}${n} 份文件待上傳或補件`,
    reviewDocs: (name, n) => `${name ? `${name} · ` : ''}${n} 份文件待審核`,
    profileGaps: n => `機構資料待補 ${n} 項`,
    expiry: {
      medical: { upcoming: '體檢即將過期', overdue: '體檢已過期' },
      medical_recheck: { upcoming: '體檢結果滿三個月，需安排複檢', overdue: '體檢結果已過期，需安排複檢' },
      contract: { upcoming: '核准函（合約）即將到期', overdue: '核准函（合約）已到期' },
    },
    due: (dueOn, daysLeft, overdue) => `${dueOn} · ${overdue ? `逾期 ${Math.abs(daysLeft)} 天` : daysLeft === 0 ? '今天到期' : `剩 ${daysLeft} 天`}`,
    chain: item => `期限全鏈${item.chainStatus === 'late' ? '來不及' : '緊繃'}：${item.bottleneckLabel}，緩衝 ${item.minBufferDays} 天${item.anchorText ? `（${item.anchorText}）` : ''}`,
    go: '前往處理',
    issues: n => `${n} 個問題`,
    showAll: n => `顯示全部 ${n} 件`, fewer: '只看前 5 件',
  },
  en: {
    title: 'To handle today',
    stats: s => `${s.cases} cases · ${s.openOrders} open requests · ${s.interviews} interviews scheduled · ${s.openTasks} open tasks`,
    empty: 'Nothing to handle today.',
    emptyHint: 'New requests, documents or upcoming deadlines will show up here.',
    kinds: { next: 'Next step', stalled: 'Stuck', missing: 'Missing', review: 'To review', expiry: 'Expiring', chat: 'Unread chat', 'deadline-chain': 'Deadline chain' },
    chatUnread: (title, n) => `${title ? `${title} · ` : ''}${n} unread message${n === 1 ? '' : 's'}`,
    openChat: 'Open chat',
    order: 'Request', caseLabel: 'Case',
    idle: n => `No progress for ${n} days (over ${STALL_DAYS})`,
    state: 'Current status: ', contact: 'Contact',
    missingDocs: (name, n) => `${name ? `${name} · ` : ''}${n} document${n === 1 ? '' : 's'} to upload or fix`,
    reviewDocs: (name, n) => `${name ? `${name} · ` : ''}${n} document${n === 1 ? '' : 's'} awaiting review`,
    profileGaps: n => `${n} agency profile item${n === 1 ? '' : 's'} to complete`,
    expiry: {
      medical: { upcoming: 'Medical exam expiring soon', overdue: 'Medical exam expired' },
      medical_recheck: { upcoming: 'Medical result is 3 months old, recheck needed', overdue: 'Medical result expired, recheck needed' },
      contract: { upcoming: 'Approval letter (contract) expiring soon', overdue: 'Approval letter (contract) expired' },
    },
    due: (dueOn, daysLeft, overdue) => `${dueOn} · ${overdue ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue` : daysLeft === 0 ? 'due today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}`,
    chain: item => `Deadline chain ${item.chainStatus === 'late' ? 'too late' : 'tight'}: ${item.bottleneckLabel}, buffer ${item.minBufferDays} day(s)${item.anchorText ? ` (${item.anchorText})` : ''}`,
    go: 'Go to it',
    issues: n => `${n} issue${n === 1 ? '' : 's'}`,
    showAll: n => `Show all ${n}`, fewer: 'Show the first 5',
  },
  tl: {
    title: 'Aasikasuhin ngayon',
    stats: s => `${s.cases} kaso · ${s.openOrders} bukas na request · ${s.interviews} naka-iskedyul na interview · ${s.openTasks} hindi pa tapos na gawain`,
    empty: 'Walang aasikasuhin ngayon.',
    emptyHint: 'Lalabas dito ang mga bagong request, dokumento o paparating na deadline.',
    kinds: { next: 'Susunod na hakbang', stalled: 'Naantala', missing: 'Kulang', review: 'Susuriin', expiry: 'Mag-e-expire', chat: 'Hindi pa nababasang chat', 'deadline-chain': 'Deadline chain' },
    chatUnread: (title, n) => `${title ? `${title} · ` : ''}${n} hindi pa nababasang mensahe`,
    openChat: 'Buksan ang chat',
    order: 'Request', caseLabel: 'Kaso',
    idle: n => `Walang progreso nang ${n} araw (higit sa ${STALL_DAYS})`,
    state: 'Kasalukuyang status: ', contact: 'Kontakin',
    missingDocs: (name, n) => `${name ? `${name} · ` : ''}${n} dokumentong iu-upload o aayusin`,
    reviewDocs: (name, n) => `${name ? `${name} · ` : ''}${n} dokumentong naghihintay ng pagsusuri`,
    profileGaps: n => `${n} item sa profile ng ahensya ang kukumpletuhin`,
    expiry: {
      medical: { upcoming: 'Malapit nang mag-expire ang medical exam', overdue: 'Nag-expire na ang medical exam' },
      medical_recheck: { upcoming: 'Tatlong buwan na ang medical result, kailangang magpa-recheck', overdue: 'Nag-expire na ang medical result, kailangang magpa-recheck' },
      contract: { upcoming: 'Malapit nang mag-expire ang approval letter (kontrata)', overdue: 'Nag-expire na ang approval letter (kontrata)' },
    },
    due: (dueOn, daysLeft, overdue) => `${dueOn} · ${overdue ? `${Math.abs(daysLeft)} araw nang overdue` : daysLeft === 0 ? 'due ngayon' : `${daysLeft} araw na lang`}`,
    chain: item => `Deadline chain ${item.chainStatus === 'late' ? 'hindi aabot' : 'masikip'}: ${item.bottleneckLabel}, buffer ${item.minBufferDays} araw${item.anchorText ? ` (${item.anchorText})` : ''}`,
    go: 'Puntahan',
    issues: n => `${n} isyu`,
    showAll: n => `Ipakita lahat ng ${n}`, fewer: 'Ipakita ang unang 5',
  },
};

// chatUnread：成員端才抓自己的聊天未讀列進清單；管理員代入版不抓
// （房間會是管理員自己的，聊天在管理頁處理），維持原本清單。
export default function HrAgencyToday({ data, onNavigate, chatUnread = false }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const guide = copyFor(NEXT_STEPS_COPY, lang);
  const [all, setAll] = useState(false);
  const [chatRooms, setChatRooms] = useState([]);
  useEffect(() => {
    if (!chatUnread) return undefined;
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/hr/chat', { cache: 'no-store' });
        if (!response.ok) return;
        const chat = await response.json();
        if (active) setChatRooms(chat.rooms || []);
      } catch { /* 下次重新整理時會再同步 */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [chatUnread]);
  const { items, stats } = agencyTodayList(data, chatUnread ? chatRooms : []);
  const shown = all ? items : items.slice(0, 5);

  const rowText = item => {
    if (item.kind === 'next') return { main: item.title, sub: item.hint };
    if (item.kind === 'stalled') return {
      main: `${item.stalledKind === 'order' ? t.order : t.caseLabel} #${item.id}${item.title ? ` · ${item.title}` : ''}${item.detail && item.stalledKind === 'order' ? ` · ${item.detail}` : ''}`,
      sub: `${t.state}${guide.states[item.stateId] || ''}｜${t.idle(item.days)}${item.contacts.length ? `｜${t.contact} ${item.contacts.map(who => guide.who[who] || who).join('、')}` : ''}`,
    };
    if (item.kind === 'missing') return {
      main: item.profileGaps ? t.profileGaps(item.count) : t.missingDocs(item.workerName, item.count),
      sub: item.docNames.slice(0, 3).join('、'),
    };
    if (item.kind === 'review') return { main: t.reviewDocs(item.workerName, item.count), sub: item.docNames.slice(0, 3).join('、') };
    if (item.kind === 'chat') return { main: t.chatUnread(item.title, item.unreadCount), sub: item.lastMessage };
    if (item.kind === 'deadline-chain') return {
      main: `${t.chain({ ...item, bottleneckLabel: deadlineChainLinkLabel(lang, item.bottleneckKey),
        anchorText: item.anchor?.date ? `${deadlineChainAnchorLabel(lang, item.anchor.basis)} ${item.anchor.date}` : '' })}${item.workerName ? ` · ${item.workerName}` : ''}`,
      sub: item.className || '',
    };
    return {
      main: `${t.expiry[item.expiryKind]?.[item.overdue ? 'overdue' : 'upcoming'] || item.expiryKind}${item.workerName ? ` · ${item.workerName}` : ''}`,
      sub: t.due(item.dueOn, item.daysLeft, item.overdue),
    };
  };

  // 去重列（第三輪第 14 項）：同一工作者／案件多個問題併一列，標題是對象、
  // 副標逐項列問題，標籤併列；每項問題在列下保留自己的前往處理動作。
  const issueSummary = issue => {
    if (issue.kind === 'missing') return t.missingDocs('', issue.count);
    if (issue.kind === 'review') return t.reviewDocs('', issue.count);
    if (issue.kind === 'expiry') return `${t.expiry[issue.expiryKind]?.[issue.overdue ? 'overdue' : 'upcoming'] || issue.expiryKind}（${t.due(issue.dueOn, issue.daysLeft, issue.overdue)}）`;
    if (issue.kind === 'stalled') return `${t.kinds.stalled} · ${t.idle(issue.days)}`;
    return rowText(issue).main;
  };
  const mergedText = item => ({
    main: [item.workerName, item.caseNumber].filter(Boolean).join(' · ') || rowText(item).main,
    sub: `${t.issues(item.issues.length)}｜${item.issues.map(issueSummary).join('｜')}`,
  });

  return <section className={styles.card} data-tour="start-card" aria-label={t.title}>
    <div className={styles.heading}>
      <h2>{t.title}</h2>
      <small className={styles.stats}>{t.stats(stats)}</small>
    </div>
    {items.length === 0
      ? <p className={styles.empty}><b>{t.empty}</b><span>{t.emptyHint}</span></p>
      : <ol className={styles.list}>{shown.map(item => {
          const merged = item.issues.length > 1;
          const { main, sub } = merged ? mergedText(item) : rowText(item);
          return <li key={item.key}>
            <div className={styles.rowWrap}>
              <button type="button" className={`${styles.row} ${styles[`row-${item.kinds[0]}`] || ''}`} onClick={() => onNavigate(item.tab, item.target)}>
                <span className={styles.tags}>{item.kinds.map(kind => <span key={kind} className={`${styles.tag} ${styles[`tag-${kind}`] || ''}`}>{t.kinds[kind]}</span>)}</span>
                <span className={styles.text}><strong>{main}</strong>{sub && <small>{sub}</small>}</span>
                <span className={styles.go}>{item.kind === 'next' && item.action ? item.action : item.kind === 'chat' ? t.openChat : t.go}</span>
              </button>
              {merged && <div className={styles.issueActions}>{item.issues.map(issue => <button key={issue.key} type="button" className={styles.issueAction} onClick={() => onNavigate(issue.tab, issue.target)}>{issueSummary(issue)} · {t.go}</button>)}</div>}
            </div>
          </li>;
        })}</ol>}
    {items.length > 5 && <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? t.fewer : t.showAll(items.length)}</button>}
    <HrStartHelp role={data.role} />
  </section>;
}

"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell } from 'lucide-react';
import styles from './HrReminders.module.css';
import { REMINDER_LABELS } from '@/lib/hr-expiry-reminders';
import { POST_ARRIVAL_LABELS } from '@/lib/hr-post-arrival';
import { employerMissingLabels } from '@/lib/hr-employer-profile';
import { collectTrainingReminders, whenLabel } from '@/lib/hr-worker-training';
import { readJson } from '@/lib/hr-read-json';
import { useLanguage } from '@/context/LanguageContext';
import { isFilled, workerMissingFields } from '@/lib/hr-resume-completeness';
import { inboxTargetUrl, inboxText, isLiveExpiryInboxDuplicate } from '@/lib/hr-inbox';
import HrCallNotify from '@/components/HrCallNotify';

const DAYS_AHEAD = 7;
const EMPLOYER_FIELDS = [
  ['name', '雇主名稱'],
  ['contact_name', '聯絡人'],
  ['phone', '電話'],
  ['email', 'Email'],
  ['address', '地址'],
];
const AGENCY_FIELDS = [['name', '仲介名稱'], ['country', '國家／地區']];

function collectProfileReminders(data) {
  const reminders = [];
  const workers = data.role === 'worker'
    ? data.workers || []
    : ['admin', 'agency'].includes(data.role) ? data.workers || [] : [];
  const workerMembers = new Set((data.members || [])
    .filter(member => member.role === 'worker' && member.active && member.worker_id)
    .map(member => Number(member.worker_id)));

  workers.filter(worker => worker.status === 'active' && (data.role !== 'admin' || workerMembers.has(Number(worker.id))))
    .forEach(worker => {
      const missing = workerMissingFields(worker);
      if (missing.length) reminders.push({
        id: `worker:${worker.id}`,
        type: 'worker',
        entityId: Number(worker.id),
        title: `${worker.name} · 履歷尚未完成`,
        detail: `待補：${missing.join('、')}`,
      });
    });

  const employers = data.role === 'admin'
    ? data.employers || []
    : data.role === 'employer' ? data.employers || []
      : data.role === 'agency' && data.agencyType === 'taiwan'
        ? (data.employers || []).filter(employer => Number(employer.agency_id) === Number(data.agencyId))
        : [];
  employers.filter(employer => employer.status === 'active').forEach(employer => {
    const missing = [...EMPLOYER_FIELDS.filter(([field]) => !isFilled(employer[field])).map(([, label]) => label), ...employerMissingLabels(employer)];
    if (missing.length) reminders.push({
      id: `employer:${employer.id}`,
      type: 'employer',
      entityId: Number(employer.id),
      title: `${employer.name || '雇主'} · 基本資料未完成`,
      detail: `待補：${missing.join('、')}`,
    });
  });

  const agencies = data.role === 'admin'
    ? data.agencies || []
    : data.role === 'agency' ? (data.agencies || []).filter(agency => Number(agency.id) === Number(data.agencyId))
      : [];
  agencies.filter(agency => agency.active).forEach(agency => {
    const missing = AGENCY_FIELDS.filter(([field]) => !isFilled(agency[field])).map(([, label]) => label);
    if (missing.length) reminders.push({
      id: `agency:${agency.id}`,
      type: 'agency',
      entityId: Number(agency.id),
      title: `${agency.name || '仲介機構'} · 基本資料未完成`,
      detail: `待補：${missing.join('、')}`,
    });
  });
  return reminders;
}

function localDate(value) {
  const dateText = String(value || '').slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function collectDateReminders(data) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cases = new Map((data.cases || []).map(item => [Number(item.id), item]));
  return (data.applicationSteps || []).flatMap(step => {
    const start = localDate(step.started_on);
    const completed = localDate(step.completed_on);
    if (completed && completed < today) return [];
    const target = start && start >= today ? start : (!completed ? start : completed >= today ? completed : null);
    if (!target) return [];
    const days = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (days > DAYS_AHEAD || (days < 0 && completed)) return [];
    const item = cases.get(Number(step.case_id));
    if (!item) return [];
    return [{
      id: `${step.case_id}:${step.step_key}`,
      workerId: Number(item.worker_id),
      worker: item.worker_name,
      caseNumber: item.case_number,
      step: step.label,
      days,
      date: target.toLocaleDateString('zh-TW'),
    }];
  }).sort((a, b) => a.days - b.days || a.date.localeCompare(b.date));
}

// variant="panel"（預設）：直接顯示提醒視窗；variant="bell"：頁首的小鈴鐺，點開才出現提醒清單。
export default function HrReminders({ data: hrData = null, onOpenProgress: openProgress, onOpenProfile: openProfile, onOpenTraining: openTraining, wide = false, variant = 'panel' }) {
  const { lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const bellRef = useRef(null);
  const popoverRef = useRef(null);
  const [popoverPosition, setPopoverPosition] = useState({ top: 72, left: 16, right: 16 });
  // 在鈴鐺的清單裡點選提醒後，先收起清單再前往對應頁面。
  const onOpenProgress = (...args) => { setOpen(false); return openProgress?.(...args); };
  const onOpenProfile = (...args) => { setOpen(false); return openProfile?.(...args); };
  const onOpenTraining = (...args) => { setOpen(false); return openTraining?.(...args); };
  const [fetchedTrainingReminders, setTrainingReminders] = useState([]);
  const [fetchedDateReminders, setDateReminders] = useState([]);
  const [fetchedExpiryReminders, setExpiryReminders] = useState([]);
  const [fetchedProfileReminders, setProfileReminders] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [inbox, setInbox] = useState({ items: [], unread: 0 });
  const [loading, setLoading] = useState(true);

  // 輪詢合併（第 14 項）：提醒需要的欄位父層（管理員／會員端）已經在輪詢
  // /api/hr 了，這裡直接吃 data prop，不再自己每 30 秒重抓一整包全量；
  // 只有收件匣（父層沒有）維持自己的 30 秒輪詢。
  // 沒傳 data 的舊掛載點退回自己抓（相容，不白屏）。
  const derived = useMemo(() => (hrData ? {
    dateReminders: collectDateReminders(hrData),
    expiryReminders: hrData.expiryReminders || [],
    profileReminders: collectProfileReminders(hrData),
    trainingReminders: hrData.role === 'worker' ? collectTrainingReminders(hrData.trainingCourses) : [],
  } : null), [hrData]);
  const dateReminders = derived?.dateReminders ?? fetchedDateReminders;
  const expiryReminders = derived?.expiryReminders ?? fetchedExpiryReminders;
  const profileReminders = derived?.profileReminders ?? fetchedProfileReminders;
  const trainingReminders = derived?.trainingReminders ?? fetchedTrainingReminders;

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        if (!hrData) {
          const hrResponse = await fetch('/api/hr', { cache: 'no-store' });
          const hr = await readJson(hrResponse);
          if (!hrResponse.ok) throw new Error('提醒暫時無法載入');
          if (!active) return;
          setDateReminders(collectDateReminders(hr));
          setExpiryReminders(hr.expiryReminders || []);
          setProfileReminders(collectProfileReminders(hr));
          setTrainingReminders(hr.role === 'worker' ? collectTrainingReminders(hr.trainingCourses) : []);
        }
        const inboxData = await fetch('/api/hr/inbox', { cache: 'no-store' }).then(response => (response.ok ? response.json() : null)).catch(() => null);
        if (!active) return;
        if (inboxData && Array.isArray(inboxData.items)) setInbox({ items: inboxData.items, unread: Number(inboxData.unread) || 0 });
      } catch {
        if (active && !hrData) {
          setDateReminders([]);
          setProfileReminders([]);
          setTrainingReminders([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
    // hrData 有無只決定要不要自己抓全量；data 內容變化由上一個 effect 處理，
    // 不因每次父層更新就重設收件匣輪詢。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!hrData]);

  useEffect(() => {
    if (!open) return undefined;
    const close = event => {
      if (!rootRef.current?.contains(event.target) && !popoverRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey); };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const trigger = bellRef.current?.getBoundingClientRect();
      if (!trigger) return;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      if (viewportWidth <= 720) {
        setPopoverPosition({ top: 72, left: 16, right: 16 });
        return;
      }
      const panelWidth = Math.min(420, viewportWidth - 32);
      const right = Math.max(16, Math.min(viewportWidth - panelWidth - 16, viewportWidth - trigger.right));
      const panelHeight = Math.min(640, viewportHeight * 0.7);
      const below = trigger.bottom + 10;
      const top = below + panelHeight <= viewportHeight - 16
        ? below
        : Math.max(16, trigger.top - panelHeight - 10);
      setPopoverPosition({ top, left: 'auto', right });
    };
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const markInbox = async payload => {
    try {
      const response = await fetch('/api/hr/inbox', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!response.ok) return;
      setInbox(current => {
        const items = current.items.map(item => (payload.all || Number(item.id) === Number(payload.id) ? { ...item, read_at: item.read_at || new Date().toISOString() } : item));
        return { items, unread: items.filter(item => !item.read_at).length };
      });
    } catch { /* 下次重新整理時會再同步 */ }
  };
  const inboxCopy = lang === 'zh'
    ? { heading: '通知', markAll: '全部標為已讀', pushHint: '開啟手機推播後，面試通知、來電與訊息會直接跳出在這台裝置上，不用打開網站。', todoHeading: '待處理事項', todoNote: '這些是依日期與資料完整度推導的待辦，完成後會自動消失，不計入鈴鐺數字，也不能標為已讀。', todoUnit: count => `${count} 項`, unreadUnit: count => `${count} 則未讀`, empty: '目前沒有提醒', loading: '正在讀取…', expand: '查看全部提醒', collapse: '收合提醒', groups: { expiry: '到期提醒', date: '近期案件日期', training: '訓練課程與證照日期', profile: '基本資料待補' } }
    : lang === 'tl'
      ? { heading: 'Mga abiso', markAll: 'Markahan lahat bilang nabasa', pushHint: 'Kapag naka-on ang push, lalabas agad sa device na ito ang mga abiso sa interview, tawag at mensahe, kahit hindi nakabukas ang website.', todoHeading: 'Mga kailangang asikasuhin', todoNote: 'Mga gawaing hinango mula sa petsa at kumpletong datos. Kusang mawawala kapag tapos na; hindi kasama sa bilang ng bell at hindi mamarkahang nabasa.', todoUnit: count => `${count} item`, unreadUnit: count => `${count} hindi pa nababasa`, empty: 'Walang abiso ngayon', loading: 'Naglo-load…', expand: 'Tingnan lahat ng abiso', collapse: 'I-collapse', groups: { expiry: 'Paalala sa expiry', date: 'Malapit na petsa ng kaso', training: 'Petsa ng training at sertipiko', profile: 'Kulang na basic info' } }
      : { heading: 'Notifications', markAll: 'Mark all as read', pushHint: 'Turn on phone push so interview notices, calls and messages pop up on this device without opening the site.', todoHeading: 'To handle', todoNote: 'Derived from dates and profile completeness. They disappear once done, are not counted in the bell badge, and cannot be marked as read.', todoUnit: count => `${count} item${count === 1 ? '' : 's'}`, unreadUnit: count => `${count} unread`, empty: 'No reminders right now', loading: 'Loading…', expand: 'View all reminders', collapse: 'Show fewer', groups: { expiry: 'Expiry reminders', date: 'Upcoming case dates', training: 'Training & certificate dates', profile: 'Profile to complete' } };
  // 到期事件只留一列：即時到期列還在時，同事的收件匣列不重複列、未讀也不重複計。
  const duplicateExpiryUnread = inbox.items.filter(item => !item.read_at && isLiveExpiryInboxDuplicate(item, expiryReminders)).length;
  const inboxRows = inbox.items.filter(item => !isLiveExpiryInboxDuplicate(item, expiryReminders)).map(item => ({ item, text: inboxText(item.kind, item.payload, lang) })).filter(row => row.text);
  // 第三輪第 7 項鈴鐺拆義：徽章只計可標已讀的收件匣未讀（按「全部標為已讀」數字就會歸零）；
  // 日期／到期／訓練／基本資料是推導待辦，獨立成「待處理事項」區，不計入徽章。
  const badgeCount = Math.max(0, inbox.unread - duplicateExpiryUnread);
  const derivedCount = dateReminders.length + expiryReminders.length + trainingReminders.length + profileReminders.length;
  // 收件匣列點了先標已讀，再跳到 payload 的站內 url（會員申請、到期等通知的落點）；
  // 沒有 url 的（例如面試通知）維持只標已讀。已在目標頁就不重載，只收起清單。
  const openInboxItem = item => {
    if (!item.read_at) void markInbox({ id: item.id });
    const url = inboxTargetUrl(item);
    setOpen(false);
    if (url && typeof window !== 'undefined' && `${window.location.pathname}${window.location.search}` !== url) window.location.assign(url);
  };
  const bell = variant === 'bell';
  // 一般模式：沒有任何提醒（或還在讀取）時不顯示整個提醒視窗；有提醒時才出現。鈴鐺模式一律顯示鈴鐺。
  const hasAny = inboxRows.length > 0 || derivedCount > 0;
  if (!bell) {
    if (loading || !hasAny) return null;
  }
  const shownCount = loading ? 0 : badgeCount;
  const countLabel = shownCount > 99 ? '99+' : shownCount;
  // 開啟手機推播的開關：鈴鐺裡永遠要找得到，所以放在「沒有提醒」的判斷之外（以前沒有任何提醒時整個開關跟著消失）。
  const pushRow = <div className={styles.pushRow}><p>{inboxCopy.pushHint}</p><HrCallNotify /></div>;
  // 提醒只留一個入口：聊天未讀改由聊天分頁的未讀徽章顯示（算未讀房間數，與佇列同單位），這裡不再重複列。
  // 兩區各自依急迫程度排序：通知區（可標已讀）與待處理事項區（推導待辦）分開列，數字不再混算。
  const derivedItems = [
    ...expiryReminders.map(item => ({ key: `expiry:${item.kind}:${item.workerId}`, group: inboxCopy.groups.expiry, rank: item.overdue ? 0 : 3, sort: item.daysLeft, node: <button type="button" className={styles.item} onClick={() => onOpenProgress?.(item.workerId)}><span className={item.overdue ? styles.dotOverdue : styles.dotDate}/><span className={styles.itemText}><strong>{(REMINDER_LABELS[item.kind] || POST_ARRIVAL_LABELS[item.kind])[item.overdue ? 'overdue' : 'upcoming']}</strong><small>{item.workerName} · {item.dueOn} · {item.overdue ? `逾期 ${Math.abs(item.daysLeft)} 天` : item.daysLeft === 0 ? '今天' : `剩 ${item.daysLeft} 天`}</small></span></button> })),
    ...dateReminders.map(item => ({ key: `date:${item.id}`, group: inboxCopy.groups.date, rank: item.days <= 0 ? 1 : 4, sort: item.days, node: <button type="button" className={styles.item} onClick={() => onOpenProgress?.(item.workerId)}><span className={item.days < 0 ? styles.dotOverdue : styles.dotDate}/><span className={styles.itemText}><strong>{item.days < 0 ? `逾期 ${Math.abs(item.days)} 天` : item.days === 0 ? '今天' : `${item.days} 天後`} · {item.step}</strong><small>{item.worker} · {item.caseNumber} · {item.date}</small></span></button> })),
    ...trainingReminders.map(item => ({ key: `training:${item.id}`, group: inboxCopy.groups.training, rank: 5, sort: item.days, node: <button type="button" className={styles.item} onClick={() => onOpenTraining?.()}><span className={styles.dotDate}/><span className={styles.itemText}><strong>{whenLabel(item.days)} · {item.title}</strong><small>{item.course} · {item.className} · {item.date}</small></span></button> })),
    ...profileReminders.map((item, index) => ({ key: `profile:${item.id}`, group: inboxCopy.groups.profile, rank: 6, sort: index, node: <button type="button" className={styles.item} onClick={() => onOpenProfile?.(item)}><span className={styles.dotProfile}/><span className={styles.itemText}><strong>{item.title}</strong><small>{item.detail}</small></span><b>補資料</b></button> })),
  ].sort((a, b) => a.rank - b.rank || a.sort - b.sort);
  const inboxItems = inboxRows.map(({ item, text }, index) => ({ key: `inbox:${item.id}`, group: inboxCopy.heading, rank: item.read_at ? 7 : 2, sort: index, node: <button type="button" className={styles.item} onClick={() => openInboxItem(item)}><span className={item.read_at ? styles.dotRead : styles.dotChat}/><span className={styles.itemText}><strong>{text.title}</strong><small style={{ whiteSpace: 'pre-line', overflow: 'visible', textOverflow: 'clip' }}>{text.body}</small><small>{new Date(item.created_at).toLocaleString(lang === 'zh' ? 'zh-TW' : lang === 'tl' ? 'fil-PH' : 'en-US')}</small></span></button> })).sort((a, b) => a.rank - b.rank || a.sort - b.sort);
  const visibleInbox = expanded ? inboxItems : inboxItems.slice(0, 5);
  const visibleDerived = expanded ? derivedItems : derivedItems.slice(0, 5);
  const totalItems = inboxItems.length + derivedItems.length;
  const renderEntries = entries => entries.map((entry, index) => <div key={entry.key} className={styles.reminderEntry}>{(index === 0 || entries[index - 1].group !== entry.group) && <div className={styles.group}><h3>{entry.group}</h3></div>}{entry.node}</div>);
  const body = <>
    {inboxItems.length > 0 && <>
      <div className={styles.sectionHeading}><h3>{inboxCopy.heading}</h3>{badgeCount > 0 && <span>{inboxCopy.unreadUnit(badgeCount)}</span>}</div>
      {renderEntries(visibleInbox)}
      {inboxRows.some(row => !row.item.read_at) && <button type="button" className={styles.markAll} onClick={() => void markInbox({ all: true })}>{inboxCopy.markAll}</button>}
    </>}
    {derivedItems.length > 0 && <>
      <div className={styles.sectionHeading}><h3>{inboxCopy.todoHeading}</h3><span>{inboxCopy.todoUnit(derivedCount)}</span></div>
      <p className={styles.sectionNote}>{inboxCopy.todoNote}</p>
      {renderEntries(visibleDerived)}
    </>}
    {(inboxItems.length > 5 || derivedItems.length > 5) && <button type="button" className={styles.markAll} aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>{expanded ? inboxCopy.collapse : inboxCopy.expand}（{totalItems}）</button>}
  </>;
  if (!bell) return <section className={`${styles.panel} ${wide ? styles.panelWide : ''}`} aria-label="提醒">
    <header className={styles.header}><div><span>提醒</span><h2>需要留意</h2></div>{shownCount > 0 && <strong aria-label={inboxCopy.unreadUnit(badgeCount)}>{countLabel}</strong>}</header>
    {pushRow}
    {body}
  </section>;
  return <div className={styles.bellRoot} ref={rootRef}>
    <button ref={bellRef} type="button" className={styles.bellButton} aria-label={shownCount > 0 ? `提醒 · ${inboxCopy.unreadUnit(badgeCount)}` : '提醒'} title="提醒" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(current => !current)}>
      <Bell size={17} />{shownCount > 0 && <b className={styles.bellBadge}>{shownCount > 99 ? '99+' : shownCount}</b>}
    </button>
    {open && typeof document !== 'undefined' && createPortal(<section ref={popoverRef} className={styles.popover} style={{ position: 'fixed', top: popoverPosition.top, left: popoverPosition.left, right: popoverPosition.right, zIndex: 2147483000 }} role="dialog" aria-label="提醒">
      <header className={styles.header}><div><span>提醒</span><h2>需要留意</h2></div>{shownCount > 0 && <strong aria-label={inboxCopy.unreadUnit(badgeCount)}>{countLabel}</strong>}</header>
      {pushRow}
      {!hasAny ? <p className={styles.empty}>{loading ? inboxCopy.loading : inboxCopy.empty}</p> : body}
    </section>, document.body)}
  </div>;
}

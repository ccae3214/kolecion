"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { PLACEMENT_END_STATUSES, RENEWAL_STATUSES, summarizePlacements, taipeiToday } from '@/lib/hr-placement';
import { POST_ARRIVAL_EN, POST_ARRIVAL_LABELS } from '@/lib/hr-post-arrival';
import styles from './HrPostArrival.module.css';

// 在台工作者管理：已入境工作者的聘僱許可到期、期滿續聘進度，以及轉換雇主／終止聘僱／失聯／期滿返國的結束紀錄與通報期限。
// 台灣仲介看自己機構負責的案件，系統管理者看全部。入境後的法定期限（入國通報、健檢、居留證…）沿用既有提醒，顯示在每位工作者上。
// 這裡只記錄與提醒，不代為通報。中文／英文文案都在 COPY；伺服器錯誤依 code 對應 COPY.errors。
const COPY = {
  zh: {
    title: '在台工作者管理',
    lead: '追蹤已入境工作者的聘僱許可到期與期滿續聘進度，並記錄轉換雇主、終止聘僱、失聯等結束事由。依《就業服務法》第 56 條，聘僱關係終止或連續曠職 3 日失去聯繫時，雇主須在 3 日內以書面通知地方主管機關、移民署與警察機關（並副知勞動部）。這裡只記錄與提醒，不代為通報；期限以日曆日計算、不順延假日，所以顯示的日期只會比法定期限早。失聯通報須依客觀事實，請勿濫用；通報單據請在「法定留存紀錄」留存。',
    loading: '讀取中…', failRead: '無法讀取在台工作者資料。', failSave: '儲存失敗', failAction: '操作失敗', saving: '儲存中…', cancel: '取消',
    summary: { active: '在職中', urgent: '需立即處理', renewal: '續聘申請期間', notices: '待通報' },
    unitCount: n => `${n} 位`,
    filters: { all: '全部', attention: '需處理', active: '在職中', renewal: '續聘期間', ended: '已結束' },
    search: '搜尋工作者、案件編號、國籍或雇主', clearSearch: '清除搜尋',
    none: '沒有符合的工作者。', empty: '目前沒有已入境的工作者。工作者在申辦進度填寫「實際入境」後會出現在這裡。',
    statuses: { active: '在職', transferred: '轉換雇主', terminated: '終止聘僱', absconded: '失聯', completed: '期滿返國' },
    attention: { urgent: '需立即處理', soon: '近期處理' },
    employer: '雇主', entry: '入境', workStart: '工作起始', arcExpiry: '居留證到期', permitEnd: '聘僱許可到期', endedOn: '結束日', updatedBy: '更新',
    renewalStatuses: { pending: '尚未處理', filed: '已送件', approved: '已核准', declined: '不續聘' },
    phases: {
      no_permit: '尚未填寫聘僱許可到期日', upcoming: date => `續聘申請期間從 ${date} 開始`, window: date => `續聘申請期間，建議 ${date} 前提出`,
      late: date => `已過建議時間，最晚須在 ${date} 前補行申請（同一移工只能補行 1 次）`, expired: '聘僱許可已到期，請確認續聘或離境安排',
      filed: '續聘已送件', approved: '續聘已核准', declined: '不續聘，請安排期滿返國或轉換',
    },
    daysLeft: n => (n < 0 ? `逾期 ${-n} 天` : n === 0 ? '今天到期' : `剩 ${n} 天`),
    deadlines: '入境後期限',
    setPermit: '設定聘僱許可', permitEndLabel: '聘僱許可到期日（留空＝清除）', renewalLabel: '續聘進度', permitHint: '請填聘僱許可函上的有效期限。', savePermit: '儲存',
    endEmployment: '登記聘僱結束', endReason: '結束原因', endedOnLabel: '結束日', note: '備註（選填）', saveEnd: '登記',
    endHints: {
      transferred: '聘僱關係終止，須在 3 日內書面通報。', terminated: '須在 3 日內書面通報。',
      absconded: '請填連續曠職 3 日並失去聯繫的那一天；須在 3 日內書面通報，且須依客觀事實，不可濫用。', completed: '期滿返國不需登記通報。',
    },
    notice: {
      title: '書面通報', due: date => `通報期限 ${date}`, pending: n => `剩 ${n} 天`, overdue: n => `已逾期 ${n} 天`,
      sent: date => `已於 ${date} 通報`, sentLate: date => `已於 ${date} 通報（逾期）`, notRequired: '期滿返國不需通報。',
    },
    recordNotice: '登記已通報', noticeDate: '通報日', saveNotice: '登記',
    reopen: '改回在職', reopenPrompt: '請輸入改回在職的原因（會寫進操作紀錄）：',
    permitSaved: '聘僱許可資料已儲存。', endSaved: '已登記聘僱結束。', noticeSaved: '已登記通報。', reopened: '已改回在職。',
    errors: {
      forbidden: '僅台灣仲介或系統管理者可以管理在台工作者。', bad_body: '請求內容不正確。', bad_case: '請選擇案件。', bad_action: '不支援的操作。', bad_date: '日期格式不正確，請使用 YYYY-MM-DD。',
      permit_date_range: '聘僱許可到期日不合理（需在 2015 年之後、未來 5 年內）。', bad_renewal: '請選擇續聘進度。', permit_required: '要標記續聘已送件、已核准或不續聘，請先填寫聘僱許可到期日。',
      bad_status: '請選擇結束原因。', end_in_future: '結束日不能晚於今天。', note_long: '備註太長（最多 300 字）。', notice_in_future: '通報日不能晚於今天。', notice_before_end: '通報日不能早於結束日。',
      notice_not_required: '這種結束原因不需要登記通報。', not_ended: '這位工作者目前是在職狀態，沒有可操作的結束紀錄。', reason_required: '請填寫原因。', reason_long: '原因太長（最多 300 字）。',
      case_not_found: '找不到此案件，或不屬於你的機構。', no_agency: '此案件沒有負責的台灣仲介，無法管理。', not_arrived: '這位工作者還沒有登記實際入境日期，請先在申辦進度填寫「實際入境」。',
      ended: '這位工作者的在台聘僱已結束；如需修改，請先改回在職。', already_ended: '已經登記過結束，請先改回在職再重新登記。', server: '操作失敗，請稍後再試。', origin: '請從本站提交資料。',
    },
  },
  en: {
    title: 'Workers in Taiwan',
    lead: 'Track permit expiry and renewal progress for workers who have arrived, and record how an employment ends (employer transfer, termination, absconding). Under Article 56 of the Employment Service Act, when the employment relationship ends or a worker is absent for 3 consecutive days and cannot be reached, the employer must notify the local competent authority, the National Immigration Agency and the police in writing within 3 days (copying the Ministry of Labor). This only records and reminds; it does not file the notice for you. Deadlines are counted in calendar days without holiday extensions, so the date shown is never later than the legal deadline. A missing-worker report must rest on objective facts and must not be misused. Keep the filed notice in “Statutory records”.',
    loading: 'Loading…', failRead: 'Unable to load the workers in Taiwan.', failSave: 'Failed to save', failAction: 'Action failed', saving: 'Saving…', cancel: 'Cancel',
    summary: { active: 'Active', urgent: 'Needs action now', renewal: 'Renewal window', notices: 'Notice due' },
    unitCount: n => `${n} ${n === 1 ? 'worker' : 'workers'}`,
    filters: { all: 'All', attention: 'Needs action', active: 'Active', renewal: 'Renewal window', ended: 'Ended' },
    search: 'Search worker, case no., nationality or employer', clearSearch: 'Clear search',
    none: 'No matching workers.', empty: 'No workers have arrived yet. A worker appears here once “Actual entry” is filled in on the application progress.',
    statuses: { active: 'Active', transferred: 'Employer transfer', terminated: 'Terminated', absconded: 'Absconded', completed: 'Contract completed' },
    attention: { urgent: 'Needs action now', soon: 'Action soon' },
    employer: 'Employer', entry: 'Arrived', workStart: 'Work start', arcExpiry: 'ARC expires', permitEnd: 'Permit expires', endedOn: 'Ended', updatedBy: 'Updated by',
    renewalStatuses: { pending: 'Not started', filed: 'Filed', approved: 'Approved', declined: 'Not renewing' },
    phases: {
      no_permit: 'Permit expiry date not entered yet', upcoming: date => `Renewal window opens on ${date}`, window: date => `Renewal window is open; file by ${date}`,
      late: date => `Past the recommended time. Last chance to file is before ${date} (a late filing is allowed only once per worker)`, expired: 'The permit has expired. Confirm renewal or departure arrangements',
      filed: 'Renewal filed', approved: 'Renewal approved', declined: 'Not renewing. Arrange the contract-end return or a transfer',
    },
    daysLeft: n => (n < 0 ? `${-n} ${-n === 1 ? 'day' : 'days'} overdue` : n === 0 ? 'Due today' : `${n} ${n === 1 ? 'day' : 'days'} left`),
    deadlines: 'Post-arrival deadlines',
    setPermit: 'Set permit', permitEndLabel: 'Permit expiry date (leave blank to clear)', renewalLabel: 'Renewal progress', permitHint: 'Enter the validity end date shown on the employment permit.', savePermit: 'Save',
    endEmployment: 'Record end of employment', endReason: 'Reason', endedOnLabel: 'End date', note: 'Note (optional)', saveEnd: 'Record',
    endHints: {
      transferred: 'The employment relationship ends; written notice is due within 3 days.', terminated: 'Written notice is due within 3 days.',
      absconded: 'Enter the day the worker had been absent for 3 consecutive days and could not be reached. Written notice is due within 3 days and must rest on objective facts; do not misuse it.', completed: 'No notice needs to be recorded when the contract simply ends.',
    },
    notice: {
      title: 'Written notice', due: date => `Notice due ${date}`, pending: n => `${n} ${n === 1 ? 'day' : 'days'} left`, overdue: n => `${n} ${n === 1 ? 'day' : 'days'} overdue`,
      sent: date => `Sent on ${date}`, sentLate: date => `Sent on ${date} (late)`, notRequired: 'No notice is needed when the contract simply ends.',
    },
    recordNotice: 'Record notice sent', noticeDate: 'Date sent', saveNotice: 'Record',
    reopen: 'Reopen as active', reopenPrompt: 'Enter the reason for reopening (it is written to the audit log):',
    permitSaved: 'Permit details saved.', endSaved: 'End of employment recorded.', noticeSaved: 'Notice recorded.', reopened: 'Reopened as active.',
    errors: {
      forbidden: 'Only the Taiwan agency or an administrator can manage workers in Taiwan.', bad_body: 'The request is not valid.', bad_case: 'Please select a case.', bad_action: 'This action is not supported.', bad_date: 'The date is not valid. Use YYYY-MM-DD.',
      permit_date_range: 'The permit expiry date is not reasonable (it must be after 2015 and within the next 5 years).', bad_renewal: 'Please select the renewal progress.', permit_required: 'Enter the permit expiry date before marking the renewal as filed, approved or not renewing.',
      bad_status: 'Please select a reason.', end_in_future: 'The end date cannot be later than today.', note_long: 'The note is too long (300 characters at most).', notice_in_future: 'The notice date cannot be later than today.', notice_before_end: 'The notice date cannot be earlier than the end date.',
      notice_not_required: 'This end reason does not need a notice to be recorded.', not_ended: 'This worker is active, so there is no ended record to work on.', reason_required: 'Please enter a reason.', reason_long: 'The reason is too long (300 characters at most).',
      case_not_found: 'Case not found, or it does not belong to your agency.', no_agency: 'This case has no responsible Taiwan agency, so it cannot be managed.', not_arrived: 'This worker has no actual entry date yet. Fill in “Actual entry” on the application progress first.',
      ended: 'Employment in Taiwan has ended for this worker. Reopen it first if you need to change anything.', already_ended: 'An end has already been recorded. Reopen it first, then record again.', server: 'Something went wrong. Please try again later.', origin: 'Please submit from this site.',
    },
  },
};

const blankPermit = row => ({ permitEndOn: row.permitEndOn || '', renewalStatus: row.renewalStatus || 'pending' });
const blankEnd = () => ({ status: 'transferred', endedOn: taipeiToday(), note: '' });
const blankNotice = () => ({ noticeSentOn: taipeiToday() });

// agencyId：系統管理者在管理後台代特定台灣仲介查看／管理在台工作者時指定；仲介登入時不用給。
export default function HrPostArrival({ agencyId = null }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [message, setMessage] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null); // { caseId, kind: 'permit' | 'end' | 'notice' }
  const [form, setForm] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const errorOf = json => t.errors[json?.code] || json?.error;
  const agencyQuery = agencyId ? `agencyId=${encodeURIComponent(agencyId)}` : '';

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/post-arrival${agencyQuery ? `?${agencyQuery}` : ''}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failRead);
      setData(json);
    } catch (error) { setMessage({ type: 'error', text: error.message }); setData({ placements: [] }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, agencyQuery]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（掛載時載入）
  useEffect(() => { void load(); }, [load]);

  const placements = data?.placements;
  const summary = useMemo(() => summarizePlacements(placements || []), [placements]);
  const keyword = search.trim().toLowerCase();
  const visible = useMemo(() => (placements || []).filter(row => {
    if (keyword) {
      const haystack = [row.workerName, row.caseNumber, row.nationality, row.employerName, row.endNote, row.updatedBy, t.statuses[row.status]];
      if (!haystack.some(value => String(value ?? '').toLowerCase().includes(keyword))) return false;
    }
    if (filter === 'attention') return row.attention !== 'none';
    if (filter === 'active') return row.status === 'active';
    if (filter === 'renewal') return row.renewal?.phase === 'window' || row.renewal?.phase === 'late';
    if (filter === 'ended') return row.status !== 'active';
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- t 只隨語言改變
  }), [placements, filter, keyword, lang]);

  async function send(method, body, okText, failText) {
    setMessage(null);
    const response = await fetch('/api/hr/post-arrival', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(agencyId ? { ...body, agencyId } : body) });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorOf(json) || failText);
    await load();
    setMessage({ type: 'success', text: okText });
  }

  function toggle(row, kind) {
    setMessage(null);
    if (open && open.caseId === row.caseId && open.kind === kind) { setOpen(null); setForm(null); return; }
    setOpen({ caseId: row.caseId, kind });
    setForm(kind === 'permit' ? blankPermit(row) : kind === 'end' ? blankEnd() : blankNotice());
  }

  async function submit(event, row, kind) {
    event.preventDefault();
    setBusyId(row.caseId);
    try {
      if (kind === 'permit') await send('POST', { type: 'permit', caseId: row.caseId, ...form }, t.permitSaved, t.failSave);
      else if (kind === 'end') await send('POST', { type: 'end', caseId: row.caseId, ...form }, t.endSaved, t.failSave);
      else await send('POST', { type: 'notice', caseId: row.caseId, ...form }, t.noticeSaved, t.failSave);
      setOpen(null); setForm(null);
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  async function reopen(row) {
    const reason = window.prompt(t.reopenPrompt, '');
    if (!reason || !reason.trim()) return;
    setBusyId(row.caseId);
    try { await send('PATCH', { type: 'reopen', caseId: row.caseId, reason }, t.reopened, t.failAction); }
    catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  const setField = patch => setForm(current => ({ ...current, ...patch }));
  const reminderLabel = reminder => {
    const zh = POST_ARRIVAL_LABELS[reminder.kind]?.[reminder.overdue ? 'overdue' : 'upcoming'] || reminder.kind;
    return lang === 'zh' ? zh : (POST_ARRIVAL_EN[zh] || zh);
  };
  const phaseText = row => {
    const renewal = row.renewal;
    if (!renewal) return '';
    const entry = t.phases[renewal.phase];
    if (typeof entry !== 'function') return entry;
    return entry(renewal.phase === 'upcoming' ? renewal.windowStart : renewal.phase === 'window' ? renewal.recommendedBy : row.permitEndOn);
  };
  const noticeText = notice => {
    if (notice.state === 'sent') return t.notice.sent(notice.sentOn);
    if (notice.state === 'sent_late') return t.notice.sentLate(notice.sentOn);
    return notice.state === 'overdue' ? t.notice.overdue(-notice.daysLeft) : t.notice.pending(notice.daysLeft);
  };

  return <section className="hr-member-card" aria-label={t.title}>
    <div className="card-title"><h2>{t.title}</h2></div>
    <p className={styles.notice}>{t.lead}</p>
    {message && <p className={message.type === 'error' ? styles.error : styles.success} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}

    {data && <div className={styles.summary}>
      {[['active', summary.active], ['urgent', summary.urgent], ['renewal', summary.renewalOpen], ['notices', summary.noticeOpen]].map(([key, count]) =>
        <div key={key} className={`${styles.stat}${key !== 'active' && count ? ` ${styles.statWarn}` : ''}`}><span>{t.summary[key]}</span><strong>{t.unitCount(count)}</strong></div>)}
    </div>}

    <label className={styles.searchBox}><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t.search} aria-label={t.search} />{search && <button type="button" onClick={() => setSearch('')} aria-label={t.clearSearch}><X size={14} /></button>}</label>

    <div className={styles.filters} role="tablist" aria-label={t.title}>
      {Object.keys(t.filters).map(key => <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? styles.filterActive : styles.filter} onClick={() => setFilter(key)}>{t.filters[key]}</button>)}
    </div>

    {!data ? <p>{t.loading}</p> : !placements.length ? <p>{t.empty}</p> : !visible.length ? <p>{t.none}</p> : <ul className={styles.list}>
      {visible.map(row => {
        const active = row.status === 'active';
        const isOpen = open?.caseId === row.caseId ? open.kind : null;
        const busy = busyId === row.caseId;
        return <li key={row.caseId} className={`${styles.item}${active ? '' : ` ${styles.itemEnded}`}`}>
          <div className={styles.itemHead}>
            <div className={styles.itemMain}>
              <strong>{row.workerName || `#${row.workerId}`}
                <span className={`${styles.badge} ${active ? styles.badge_active : styles.badge_ended}`}>{t.statuses[row.status]}</span>
                {row.attention !== 'none' && <span className={`${styles.badge} ${styles[`badge_${row.attention}`]}`}>{t.attention[row.attention]}</span>}
              </strong>
              <small>{[row.caseNumber, row.nationality].filter(Boolean).join(' · ')}{row.employerName ? ` · ${t.employer}: ${row.employerName}` : ''}</small>
              <small>{t.entry}: {row.entryOn || '—'} · {t.workStart}: {row.workStartOn || '—'} · {t.arcExpiry}: {row.arcExpiryOn || '—'}</small>
              {active && <small>{t.permitEnd}: {row.permitEndOn || '—'}{row.permitEndOn && row.renewalStatus !== 'pending' ? ` · ${t.renewalStatuses[row.renewalStatus]}` : ''}</small>}
              {active && <small className={row.renewal.phase === 'late' || row.renewal.phase === 'expired' ? styles.warnText : undefined}>{phaseText(row)}{row.renewal.daysLeft !== null && row.renewal.phase !== 'filed' && row.renewal.phase !== 'approved' && row.renewal.phase !== 'declined' ? ` · ${t.daysLeft(row.renewal.daysLeft)}` : ''}</small>}
              {!active && <small>{t.endedOn}: {row.endedOn}{row.endNote ? ` · ${row.endNote}` : ''}{row.updatedBy ? ` · ${t.updatedBy}: ${row.updatedBy}` : ''}</small>}
              {!active && (row.notice
                ? <small className={row.notice.state === 'overdue' ? styles.warnText : undefined}>{t.notice.title}: {t.notice.due(row.notice.dueOn)} · {noticeText(row.notice)}</small>
                : <small>{t.notice.notRequired}</small>)}
            </div>
            <div className={styles.actions}>
              {active && <button type="button" className={styles.smallButton} onClick={() => toggle(row, 'permit')}>{t.setPermit}</button>}
              {active && <button type="button" className={`${styles.smallButton} ${styles.danger}`} onClick={() => toggle(row, 'end')}>{t.endEmployment}</button>}
              {!active && row.notice && !row.noticeSentOn && <button type="button" className={styles.smallButton} onClick={() => toggle(row, 'notice')}>{t.recordNotice}</button>}
              {!active && <button type="button" className={styles.smallButton} disabled={busy} onClick={() => void reopen(row)}>{t.reopen}</button>}
            </div>
          </div>

          {active && row.reminders.length > 0 && <div className={styles.reminders}>
            <small className={styles.remindersTitle}>{t.deadlines}</small>
            <ul>{row.reminders.map(reminder => <li key={reminder.kind} className={reminder.overdue ? styles.warnText : undefined}>{reminderLabel(reminder)} · {reminder.dueOn} · {t.daysLeft(reminder.daysLeft)}</li>)}</ul>
          </div>}

          {isOpen === 'permit' && form && <form className={styles.inlineForm} onSubmit={event => submit(event, row, 'permit')}>
            <label className={styles.field}>{t.permitEndLabel}<input type="date" value={form.permitEndOn} onChange={event => setField({ permitEndOn: event.target.value })} /></label>
            <label className={styles.field}>{t.renewalLabel}<select value={form.renewalStatus} onChange={event => setField({ renewalStatus: event.target.value })}>{RENEWAL_STATUSES.map(key => <option key={key} value={key}>{t.renewalStatuses[key]}</option>)}</select></label>
            <small className={`${styles.hint} ${styles.wide}`}>{t.permitHint}</small>
            <div className={`${styles.formActions} ${styles.wide}`}><button type="button" className={styles.smallButton} onClick={() => toggle(row, 'permit')}>{t.cancel}</button><button type="submit" disabled={busy}>{busy ? t.saving : t.savePermit}</button></div>
          </form>}

          {isOpen === 'end' && form && <form className={styles.inlineForm} onSubmit={event => submit(event, row, 'end')}>
            <label className={styles.field}>{t.endReason}<select value={form.status} onChange={event => setField({ status: event.target.value })}>{PLACEMENT_END_STATUSES.map(key => <option key={key} value={key}>{t.statuses[key]}</option>)}</select></label>
            <label className={styles.field}>{t.endedOnLabel}<input type="date" max={taipeiToday()} value={form.endedOn} onChange={event => setField({ endedOn: event.target.value })} required /></label>
            <small className={`${styles.hint} ${styles.wide}`}>{t.endHints[form.status]}</small>
            <label className={`${styles.field} ${styles.wide}`}>{t.note}<input type="text" maxLength={300} value={form.note} onChange={event => setField({ note: event.target.value })} /></label>
            <div className={`${styles.formActions} ${styles.wide}`}><button type="button" className={styles.smallButton} onClick={() => toggle(row, 'end')}>{t.cancel}</button><button type="submit" disabled={busy}>{busy ? t.saving : t.saveEnd}</button></div>
          </form>}

          {isOpen === 'notice' && form && <form className={styles.inlineForm} onSubmit={event => submit(event, row, 'notice')}>
            <label className={styles.field}>{t.noticeDate}<input type="date" max={taipeiToday()} min={row.endedOn || undefined} value={form.noticeSentOn} onChange={event => setField({ noticeSentOn: event.target.value })} required /></label>
            <div className={styles.formActions}><button type="button" className={styles.smallButton} onClick={() => toggle(row, 'notice')}>{t.cancel}</button><button type="submit" disabled={busy}>{busy ? t.saving : t.saveNotice}</button></div>
          </form>}
        </li>;
      })}
    </ul>}
  </section>;
}

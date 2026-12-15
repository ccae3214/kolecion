"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { FOLLOWUP_STATUSES, FOLLOWUP_TYPES } from '@/lib/hr-welfare-followups';
import styles from './HrAgencyProfile.module.css';

const COPY = {
  zh: { title: '在台工作者追蹤紀錄', lead: '記錄訪查、電話、訊息與申訴，並可按季匯出 CSV（內部整理用，不是 DMW 官方表格）。', worker: '工作者', choose: '請選擇', date: '聯絡日期', type: '方式', status: '狀況', note: '內容', save: '儲存紀錄', saved: '紀錄已儲存。', fail: '操作失敗，請稍後再試。', none: '目前沒有紀錄。', quarter: '季度', download: '下載季度 CSV', arrived: '已入境',
    types: { visit: '訪查', call: '電話', message: '訊息', complaint: '申訴' }, statuses: { ok: '正常', open: '待處理', resolved: '已解決' },
    errors: { worker_required: '請選擇工作者。', bad_date: '日期不正確，且不能是未來日期。', note_required: '請填寫內容。' } },
  en: { title: 'Deployed worker follow-ups', lead: 'Record visits, calls, messages and complaints, and export a quarterly CSV (an internal summary, not an official DMW form).', worker: 'Worker', choose: 'Please choose', date: 'Contact date', type: 'Contact type', status: 'Status', note: 'Notes', save: 'Save record', saved: 'Record saved.', fail: 'Something went wrong. Please try again.', none: 'No records yet.', quarter: 'Quarter', download: 'Download quarterly CSV', arrived: 'arrived',
    types: { visit: 'Visit', call: 'Call', message: 'Message', complaint: 'Complaint' }, statuses: { ok: 'OK', open: 'Open', resolved: 'Resolved' },
    errors: { worker_required: 'Please choose a worker.', bad_date: 'The date is not valid and cannot be in the future.', note_required: 'Please enter the notes.' } },
};

const today = () => new Date().toISOString().slice(0, 10);
const blank = () => ({ workerId: '', contactDate: today(), contactType: 'call', status: 'ok', note: '' });
function recentQuarters() {
  const now = new Date();
  const index = now.getFullYear() * 4 + Math.floor(now.getMonth() / 3);
  return [0, 1, 2, 3].map(back => `${Math.floor((index - back) / 4)}-Q${((index - back) % 4) + 1}`);
}

// agencyId：系統管理者指定要看／記錄哪一間菲律賓仲介的追蹤；仲介自己用時不用給。
export default function HrWelfareFollowups({ agencyId = null }) {
  const agencyQuery = agencyId ? `agencyId=${encodeURIComponent(agencyId)}` : '';
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState({ workers: [], rows: [] });
  const [form, setForm] = useState(blank);
  const [quarter, setQuarter] = useState(() => recentQuarters()[0]);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/welfare-followups${agencyQuery ? `?${agencyQuery}` : ''}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('read');
      setData(await response.json());
    } catch { setMessage({ type: 'error', key: 'fail' }); }
  }, [agencyQuery]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（掛載時載入）
  useEffect(() => { void load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setMessage(null);
    try {
      const response = await fetch('/api/hr/welfare-followups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(agencyId ? { ...form, agencyId } : form) });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage({ type: 'error', key: 'fail', code: json.code }); return; }
      setForm(blank()); setMessage({ type: 'success', key: 'saved' });
      await load();
    } catch { setMessage({ type: 'error', key: 'fail' }); }
    finally { setSaving(false); }
  }

  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  return <section className="hr-member-card" translate="no">
    <h2>{t.title}</h2>
    <p>{t.lead}</p>
    {message && <p className={message.type === 'error' ? 'hr-request-error' : 'hr-request-success'} role={message.type === 'error' ? 'alert' : 'status'}>{t.errors[message.code] || t[message.key]}</p>}
    <form onSubmit={submit} className={styles.upload}>
      <label className={styles.field}><span>{t.worker}</span><select value={form.workerId} onChange={set('workerId')} required><option value="">{t.choose}</option>{data.workers.map(worker => <option key={worker.id} value={worker.id}>{worker.name}{worker.arrived_on ? `（${t.arrived} ${worker.arrived_on}）` : ''}</option>)}</select></label>
      <label className={styles.field}><span>{t.date}</span><input type="date" value={form.contactDate} max={today()} onChange={set('contactDate')} required /></label>
      <label className={styles.field}><span>{t.type}</span><select value={form.contactType} onChange={set('contactType')}>{FOLLOWUP_TYPES.map(key => <option key={key} value={key}>{t.types[key]}</option>)}</select></label>
      <label className={styles.field}><span>{t.status}</span><select value={form.status} onChange={set('status')}>{FOLLOWUP_STATUSES.map(key => <option key={key} value={key}>{t.statuses[key]}</option>)}</select></label>
      <label className={`${styles.field} ${styles.wide}`}><span>{t.note}</span><input value={form.note} maxLength={1000} onChange={set('note')} required /></label>
      <div className={`${styles.uploadRow} ${styles.wide}`}><span /><button type="submit" disabled={saving}>{t.save}</button></div>
    </form>
    <p><label>{t.quarter} <select value={quarter} onChange={event => setQuarter(event.target.value)}>{recentQuarters().map(value => <option key={value}>{value}</option>)}</select></label> <a href={`/api/hr/welfare-followups?quarter=${quarter}${agencyQuery ? `&${agencyQuery}` : ''}`}>{t.download}</a></p>
    {data.rows.length ? <ul className={styles.list}>{data.rows.map(row => <li className={styles.item} key={row.id}><span className={styles.itemMain}><strong>{row.worker_name}</strong><small>{row.contact_date} · {t.types[row.contact_type]} · {t.statuses[row.status]} · {row.created_by}</small><small>{row.note}</small></span></li>)}</ul> : <p>{t.none}</p>}
  </section>;
}

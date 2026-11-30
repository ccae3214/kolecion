"use client";

// 系統管理頁：管理者新增／編輯媒合需求單的視窗。雇主在編輯時不能更換。
import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import styles from './HrManagement.module.css';
import { useHrDialog } from '@/lib/use-hr-dialog';
import { CareRecipientFields, WorkPeriodFields } from '@/components/HrEmployerFields';
import { EMPTY_CARE_RECIPIENT, needsCareRecipient } from '@/lib/hr-employer-profile';

const JOB_TYPES = ['家庭看護', '家庭幫傭', '機構看護工', '工廠技術工', '農工'];
const STATUS_OPTIONS = [['open', '媒合中'], ['filled', '已額滿'], ['cancelled', '已取消']];
const day = value => (value ? String(value).slice(0, 10) : '');
const str = value => (value === null || value === undefined ? '' : String(value));

export default function HrAdminJobOrderModal({ record, employers, agencyContacts, close, onSubmit }) {
  const editing = Boolean(record);
  const dialogRef = useRef(null);
  const handleKeyDown = useHrDialog(dialogRef, close);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const assignment = record?.broker_member_id;
  const [form, setForm] = useState(() => ({
    employerId: str(record?.employer_id),
    jobType: record?.job_type || '家庭看護',
    headcount: str(record?.headcount || 1),
    expectedStartDate: day(record?.expected_start_date),
    description: record?.description || '',
    monthlySalary: str(record?.monthly_salary),
    workMonths: str(record?.work_months),
    workDays: str(record?.work_days),
    issueDate: day(record?.issue_date),
    careRecipient: { ...EMPTY_CARE_RECIPIENT, ...(record?.care_recipient || {}) },
    brokerMemberId: str(record?.broker_member_id ?? assignment),
    status: record?.status || 'open',
  }));
  const set = patch => setForm(current => ({ ...current, ...patch }));
  const employer = employers.find(item => String(item.id) === String(form.employerId));
  const agencyId = Number(employer?.agency_id || 0);
  const brokers = agencyContacts.filter(member => Number(member.agency_id) === agencyId);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    const payload = {
      type: editing ? 'job-order-admin-update' : 'job-order-admin-create',
      employerId: Number(form.employerId), jobType: form.jobType, headcount: Number(form.headcount),
      expectedStartDate: form.expectedStartDate, description: form.description, monthlySalary: form.monthlySalary,
      workMonths: form.workMonths, workDays: form.workDays, issueDate: form.issueDate,
      careRecipient: needsCareRecipient(form.jobType) ? form.careRecipient : undefined,
      brokerMemberId: form.brokerMemberId || null,
    };
    if (editing) { payload.id = record.id; payload.status = form.status; }
    const message = await onSubmit(payload);
    setSaving(false);
    if (message) setError(message);
  }

  return <div className={styles.modalBackdrop} onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <form ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} className={styles.modal} onSubmit={handleSubmit} autoComplete="off" role="dialog" aria-modal="true" aria-labelledby="admin-order-modal-title">
      <div className={styles.modalHeader}>
        <div><span className={styles.kicker}>人力仲介資料</span><h2 id="admin-order-modal-title">{editing ? `編輯需求單 #${record.id}` : '新增需求單'}</h2></div>
        <button type="button" className={styles.iconButton} onClick={close} aria-label="關閉"><X size={18} /></button>
      </div>
      <label className={styles.field}>雇主
        <select required disabled={editing} value={form.employerId} onChange={event => set({ employerId: event.target.value, brokerMemberId: '' })}>
          <option value="">請選擇</option>
          {employers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className={styles.formGrid}>
        <label className={styles.field}>工作類型
          <select value={form.jobType} onChange={event => set({ jobType: event.target.value })}>{JOB_TYPES.map(type => <option key={type} value={type}>{type}</option>)}</select>
        </label>
        <label className={styles.field}>需求人數
          <input type="number" min="1" max="100" required value={form.headcount} onChange={event => set({ headcount: event.target.value })} />
        </label>
        <label className={styles.field}>預計到職日期
          <input type="date" value={form.expectedStartDate} onChange={event => set({ expectedStartDate: event.target.value })} />
        </label>
        <label className={styles.field}>預計月薪（新臺幣，選填）
          <input type="number" min="1" max="1000000" inputMode="numeric" value={form.monthlySalary} onChange={event => set({ monthlySalary: event.target.value })} />
        </label>
      </div>
      <label className={styles.field}>工作內容／條件
        <textarea rows="3" maxLength={3000} value={form.description} onChange={event => set({ description: event.target.value })} />
      </label>
      <div className={styles.formGrid}>
        <WorkPeriodFields months={form.workMonths} days={form.workDays} onChange={patch => set(patch)} />
        <label className={styles.field}>發文日（選填）
          <input type="date" value={form.issueDate} onChange={event => set({ issueDate: event.target.value })} />
          <small className={styles.formHint}>備註：自發文日起 6+3 個月有效期限</small>
        </label>
      </div>
      {needsCareRecipient(form.jobType) && <CareRecipientFields value={form.careRecipient} onChange={careRecipient => set({ careRecipient })} />}
      <div className={styles.formGrid}>
        <label className={styles.field}>指定業務（選填）
          <select value={form.brokerMemberId} onChange={event => set({ brokerMemberId: event.target.value })}>
            <option value="">不指定業務</option>
            {brokers.map(member => <option key={member.id} value={member.id}>{member.display_name}</option>)}
          </select>
        </label>
        {editing && <label className={styles.field}>需求狀態
          <select value={form.status} onChange={event => set({ status: event.target.value })}>{STATUS_OPTIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
        </label>}
      </div>
      {error && <p className={styles.formError} role="alert">{error}</p>}
      <div className={styles.modalActions}>
        <button type="button" className={styles.secondaryButton} onClick={close}>取消</button>
        <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? '儲存中…' : editing ? '儲存修改' : '建立需求單'}</button>
      </div>
    </form>
  </div>;
}

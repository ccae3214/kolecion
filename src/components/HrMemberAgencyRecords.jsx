"use client";

import HrSearchBar from '@/components/HrSearchBar';
import { useListMemoryState } from '@/lib/hr-list-memory';

import HrRecordTable from '@/components/HrRecordTable';
import HrWorkerDocumentsZipLink from '@/components/HrWorkerDocumentsZipLink';
import HrWorkerProgressLink from '@/components/HrWorkerProgressLink';
import { useLanguage } from '@/context/LanguageContext';
import { pickLang } from '@/lib/language';
import styles from './HrManagement.module.css';

// 仲介與工作者在「仲介／雇主／工作者資料」分頁看到的列表：寬螢幕是表格，手機與平板是卡片。
const EMPLOYER_TYPES = { home_care: '家庭看護', factory: '工廠', domestic_helper: '家庭幫傭', nursing_home: '安養機構', other: '其他' };
const typeText = item => EMPLOYER_TYPES[item.employer_type] || '其他';
const statusText = item => item.status === 'active' ? '啟用' : '停用';
const statusColumn = { label: '狀態', as: 'badge', cell: statusText, cardCell: item => <span className={`${styles.status} ${item.status === 'active' ? styles.statusOpen : styles.statusNeutral}`}>{statusText(item)}</span> };
const wrap = 'hr-member-table-wrap';

export function HrAgencyEmployerRecords({ data, onEdit, onAct }) {
  // 搜尋記憶與工作者清單各自獨立（第三輪第 12 項），切換清單不互相套用。
  const [query, setQuery] = useListMemoryState('member-agency-employers', '');
  const q = query.trim().toLowerCase();
  const employers = q ? data.employers.filter(item => [item.name, item.contact_name, item.phone, item.email].some(value => String(value || '').toLowerCase().includes(q))) : data.employers;
  return <section className="hr-member-card" style={{ padding: '16px 20px' }}><div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}><h2 style={{ fontSize: '17px', margin: 0 }}>所屬雇主</h2></div><HrSearchBar value={query} onChange={setQuery} placeholder="搜尋雇主姓名、聯絡人、電話或 Email…" ariaLabel="搜尋雇主" style={{ marginBottom: 12 }} />{employers.length ? <HrRecordTable wrapClassName={wrap} rows={employers} columns={[
    { label: '雇主', as: 'title', cell: item => item.name },
    { label: '類型', cell: typeText },
    { label: '聯絡人', cell: item => item.contact_name || '—' },
    { label: '電話', cell: item => item.phone || '—' },
  ]} actions={item => Number(item.agency_id) === Number(data.agencyId) && <>{onAct && <button className="table-action" onClick={() => onAct(item)}>代操作</button>}<button className="table-action" onClick={() => onEdit(item)}>編輯</button></>} /> : <p>{q ? '沒有符合搜尋的雇主。' : '目前尚無所屬雇主。'}</p>}</section>;
}

export function HrAgencyCaseRecords({ data, onStatus, onProgress }) {
  const progress = item => {
    const steps = data.applicationSteps.filter(step => Number(step.case_id) === Number(item.id));
    const completed = steps.filter(step => step.started_on || step.completed_on || step.note).length;
    return <>{completed}/{steps.length} 項已更新</>;
  };
  return <section className="hr-member-card" style={{ padding: '16px 20px', marginTop: '16px' }}><h2 style={{ fontSize: '17px', margin: '0 0 12px' }}>雇主案件與工作者進度</h2><HrRecordTable wrapClassName={wrap} rows={data.cases} columns={[
    { label: '案件編號', cell: item => item.case_number },
    { label: '雇主', cell: item => item.employer_name },
    { label: '工作者', as: 'title', cell: item => item.worker_name },
    { label: '進度', cell: progress },
    { label: '案件狀態', as: 'body', cell: item => <select className="case-status" aria-label="案件狀態" value={item.status} onChange={event => onStatus(item, event.target.value)}><option value="open">進行中</option><option value="on_hold">暫停</option><option value="closed">結案</option></select> },
  ]} actions={item => <button className="table-action" onClick={() => { const worker = data.workers.find(row => Number(row.id) === Number(item.worker_id)); if (worker) onProgress(worker); }}>查看進度</button>} /></section>;
}

export function HrAgencyWorkerRecords({ data, philippines, onAdd, onProfile, onProgress, onResume, resumeLoading, onEdit, onToggle, onDelete }) {
  const { lang } = useLanguage();
  const [query, setQuery] = useListMemoryState('member-agency-workers', '');
  const q = query.trim().toLowerCase();
  const workers = q ? data.workers.filter(item => [item.name, item.nationality, item.job_preference, item.email, item.phone].some(value => String(value || '').toLowerCase().includes(q))) : data.workers;
  const caseCount = item => data.cases.filter(row => Number(row.worker_id) === Number(item.id)).length;
  const actions = item => {
    const count = caseCount(item);
    return <>
      <button className="table-action" onClick={() => count ? onProgress(item) : onProfile(item)}>{count ? '查看進度' : '查看資料'}</button>
      {count > 0 && <HrWorkerDocumentsZipLink workerId={item.id} />}
      <HrWorkerDocumentsZipLink workerId={item.id} variant="entry" />
      <button className="table-action" disabled={resumeLoading} onClick={() => void onResume(item)}>下載履歷 PDF</button>
      {philippines && Number(item.agency_id) === Number(data.agencyId) && <>
        <HrWorkerProgressLink workerId={item.id} />
        <button className="table-action" onClick={() => onEdit(item)}>編輯</button>
        <button className="table-action" onClick={() => onToggle(item)}>{item.status === 'active' ? '停用' : '啟用'}</button>
        <button className="table-action" onClick={() => onDelete(item)}>移除工作者</button>
      </>}
    </>;
  };
  return <section className="hr-member-card" style={{ padding: '16px 20px' }}><div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}><h2 style={{ fontSize: '17px', margin: 0 }}>{philippines ? '所屬工作者與申辦進度' : '案件相關工作者'}</h2>{philippines && <button style={{ minHeight: '36px', padding: '0 14px', borderRadius: '8px', background: '#176b54', color: '#fff', border: 0, fontWeight: 700, cursor: 'pointer' }} onClick={() => onAdd()}>新增工作者</button>}</div><HrSearchBar value={query} onChange={setQuery} placeholder="搜尋工作者姓名、國籍、工作意向、電話或 Email…" ariaLabel="搜尋工作者" style={{ marginBottom: 12 }} />{workers.length ? <HrRecordTable wrapClassName={wrap} rows={workers} columns={[
    { label: '姓名', as: 'title', cell: item => <button className="worker-link" onClick={() => onProfile(item)}>{item.name}</button>, cardCell: item => item.name },
    { label: '國籍', cell: item => item.nationality || '—' },
    { label: '工作意向', cell: item => item.job_preference || '—' },
    { label: '申請案件', cell: item => { const count = caseCount(item); return count ? <span translate="no">{pickLang(lang, `${count} 件`, `${count} ${count === 1 ? 'case' : 'cases'}`, `${count} kaso`)}</span> : '尚未媒合'; } },
    statusColumn,
  ]} actions={actions}
  // 表格點姓名可看資料；卡片的姓名不是按鈕，有案件的工作者另補「查看資料」。
  cardActions={item => <>{caseCount(item) > 0 && <button className="table-action" onClick={() => onProfile(item)}>查看資料</button>}{actions(item)}</>} /> : <p>{q ? '沒有符合搜尋的工作者。' : '目前沒有相關工作者。'}</p>}</section>;
}

export function HrWorkerEmployerRecords({ data }) {
  return <section className="hr-member-card"><h2>我的雇主</h2><HrRecordTable wrapClassName={wrap} rows={data.employers} columns={[
    { label: '雇主', as: 'title', cell: item => item.name },
    { label: '類型', cell: typeText },
    { label: '聯絡人', cell: item => item.contact_name || '—' },
    statusColumn,
  ]} /></section>;
}

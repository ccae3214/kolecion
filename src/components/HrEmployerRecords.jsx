"use client";

import HrRecordTable from '@/components/HrRecordTable';
import HrWorkerDocumentsZipLink from '@/components/HrWorkerDocumentsZipLink';
import styles from './HrManagement.module.css';

// 雇主工作區「仲介／雇主資料」的兩個列表：寬螢幕是表格，手機與平板是卡片。
const CASE_STATUS = { open: '進行中', on_hold: '暫停', closed: '結案' };
const Badge = ({ open, children }) => <span className={`${styles.status} ${open ? styles.statusOpen : styles.statusNeutral}`}>{children}</span>;

export function HrEmployerCaseRecords({ data, onProgress }) {
  const progress = item => {
    const steps = data.applicationSteps.filter(step => Number(step.case_id) === Number(item.id));
    const completed = steps.filter(step => step.started_on || step.completed_on || step.note).length;
    return <>{completed}/{steps.length} 項已更新</>;
  };
  return <section className="hr-member-card"><h2>所屬仲介案件與配工工作者</h2>
    <HrRecordTable wrapClassName="hr-member-table-wrap" rows={data.cases} columns={[
      { label: '案件編號', cell: item => item.case_number },
      { label: '工作者', as: 'title', cell: item => item.worker_name },
      { label: '進度', cell: progress },
      { label: '狀態', as: 'badge', cell: item => CASE_STATUS[item.status] || item.status, cardCell: item => <Badge open={item.status === 'open'}>{CASE_STATUS[item.status] || item.status}</Badge> },
    ]} actions={item => <>
      <button className="table-action" onClick={() => { const worker = data.workers.find(row => Number(row.id) === Number(item.worker_id)); if (worker) onProgress(worker); }}>查看工作者進度</button>
      <HrWorkerDocumentsZipLink workerId={item.worker_id} />
    </>} />
  </section>;
}

export function HrEmployerWorkerRecords({ data, onProgress, onProfile, onResume, resumeLoading }) {
  const statusText = item => item.status === 'active' ? '啟用' : '停用';
  const hasCase = item => data.cases.some(row => Number(row.worker_id) === Number(item.id));
  return <section className="hr-member-card"><h2>我的工作者與未媒合人選</h2>
    <HrRecordTable wrapClassName="hr-member-table-wrap" rows={data.workers.filter(item => !item.sharedAgencyCaseOnly)} columns={[
      { label: '姓名', as: 'title', cell: item => item.name },
      { label: '國籍', cell: item => item.nationality || '—' },
      { label: '工作意向', cell: item => item.job_preference || '—' },
      { label: '所屬仲介', wide: true, cell: item => data.agencies.find(row => Number(row.id) === Number(item.agency_id))?.name || '—' },
      { label: '狀態', as: 'badge', cell: statusText, cardCell: item => <Badge open={item.status === 'active'}>{statusText(item)}</Badge> },
      { label: '進度', as: 'body', cell: item => hasCase(item) ? <><button className="table-action" onClick={() => onProgress(item)}>查看進度</button><HrWorkerDocumentsZipLink workerId={item.id} /></> : '尚未媒合' },
      { label: '履歷', as: 'body', cell: item => <><button className="table-action" onClick={() => onProfile(item)}>查看履歷</button><button className="table-action" disabled={resumeLoading} onClick={() => void onResume(item)}>下載 PDF</button></> },
    ]} />
  </section>;
}

"use client";

import { MATCH_STEPS, orderJourney, workspaceTasks } from '@/lib/hr-workflow';
import HrStartHelp from '@/components/HrStartHelp';
import styles from './HrJourney.module.css';

export function OrderJourney({ order, data }) {
  const flow = orderJourney(order, data.orderAgencies, data.orderRoutes, data.orderCandidates);
  return <div className={styles.journey} aria-label="配對進度">
    <ol>{MATCH_STEPS.map((label, index) => <li key={label} aria-current={order.status !== 'cancelled' && index === flow.step ? 'step' : undefined} className={index < flow.step ? styles.done : index === flow.step ? styles.current : ''}><span>{index + 1}</span>{label}</li>)}</ol>
    <p role="status">{flow.next}</p>
  </div>;
}

export function WorkspaceStart({ data, onNavigate }) {
  const task = workspaceTasks(data);
  const isWorker = data.role === 'worker';
  // 工作者的必要文件與來台程序就在本頁下方：按鈕捲到該區塊，不跳回本頁（死按鈕）。
  // 待補文件數只在上方「我的案件與待辦」指標出現一次，這裡不再重複數字。
  const openTask = () => {
    if (isWorker) document.getElementById('worker-documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else onNavigate(task.tab);
  };
  return <section className={styles.start} data-tour="start-card" aria-label="下一步"><div><span className={styles.eyebrow}>下一步</span><h2>{task.title}</h2><p>{task.hint}</p>{task.notice && <p className={styles.notice}>{task.notice.text}<button type="button" className={styles.noticeLink} onClick={() => onNavigate(task.notice.tab)}>{task.notice.action}</button></p>}<HrStartHelp role={data.role} /></div><div className={styles.nextAction}>{!isWorker && <strong>{task.count} <small>{task.countLabel || '張進行中需求'}</small></strong>}{isWorker && <button type="button" onClick={() => onNavigate('basic')}>完善本人履歷</button>}<button type="button" onClick={openTask}>{task.action}</button></div></section>;
}

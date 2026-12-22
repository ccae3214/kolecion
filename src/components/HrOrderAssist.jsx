"use client";

import { useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { translateHrText } from '@/lib/hr-translations';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { orderJourney, orderAllowsPicking, MATCH_STEPS } from '@/lib/hr-workflow';
import { canCancelOrder, canWithdrawCandidate } from '@/lib/hr-order-retract-shared';
import { recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import { interviewInputToIso, interviewIsoToInput, interviewTimeLabel } from '@/lib/hr-interview-time';
import styles from './HrOrderAssist.module.css';

// 系統管理者／台灣仲介代雇主推進需求單：挑選人選 → 安排面試 → 錄用或未錄用。
// 直接展開、進來就自動載入可挑選的工作者，不需要再點開或按「載入」。
const COPY = {
  zh: {
    withdraw: '撤回人選', withdrawAsk: name => `確定代雇主撤回 ${name}？撤回後不會再安排面試或錄用，工作者資料與紀錄都會保留。`, withdrawn: '已撤回人選。',
    cancelOrder: '取消需求單', cancelAsk: '確定代雇主取消這張需求單？取消後仲介不會再處理，已建立的紀錄會保留。請先取得雇主同意。', cancelled: '需求單已取消。', keepOrder: '保留需求',
    title: '代雇主處理進度', pick: '挑選工作者', loading: '載入可挑選的工作者…', retry: '重新載入', choose: '選擇工作者', add: '加入人選',
    none: '目前沒有符合條件的工作者（需工作類型相符、尚無案件，且菲律賓仲介已完成相互認證）。',
    time: '面試時間（台灣時間）', schedule: '儲存面試時間', hire: '錄用', reject: '未錄用',
    hireAsk: name => `確定代雇主錄用 ${name}？錄用後會建立正式申辦案件。請先取得雇主同意。`,
    rejectAsk: name => `確定代雇主將 ${name} 標記為未錄用？`,
    picked: '已加入人選。', scheduled: '面試時間已安排。', hired: '已錄用，案件已建立。', rejected: '已標記為未錄用。',
    badTime: '請選擇正確的面試日期與時間。', failed: '送出失敗，請稍後再試。', busy: '處理中…',
  },
  en: {
    withdraw: 'Withdraw candidate', withdrawAsk: name => `Withdraw ${name} on the employer’s behalf? No interview or hire will be arranged. The worker’s profile and records are kept.`, withdrawn: 'Candidate withdrawn.',
    cancelOrder: 'Cancel job order', cancelAsk: 'Cancel this job order on the employer’s behalf? Agencies will stop working on it and existing records are kept. Get the employer’s consent first.', cancelled: 'Job order cancelled.', keepOrder: 'Keep it',
    title: 'Handle this order for the employer', pick: 'Pick a worker', loading: 'Loading available workers…', retry: 'Reload', choose: 'Select a worker', add: 'Add candidate',
    none: 'No eligible workers right now (job type must match, no existing case, and the Philippine agency must be mutually certified).',
    time: 'Interview time (Taiwan time)', schedule: 'Save interview time', hire: 'Hire', reject: 'Not hired',
    hireAsk: name => `Hire ${name} on the employer’s behalf? This creates a formal case. Get the employer’s consent first.`,
    rejectAsk: name => `Mark ${name} as not hired on the employer’s behalf?`,
    picked: 'Candidate added.', scheduled: 'Interview scheduled.', hired: 'Hired. The case has been created.', rejected: 'Marked as not hired.',
    badTime: 'Please choose a valid interview date and time.', failed: 'Could not submit. Please try again.', busy: 'Working…',
  },
};

// 系統管理者用自己的名義指定／撤回人選（不是「代雇主」）；雇主同意後的錄用、未錄用、取消需求單仍是代雇主操作。
const ADMIN_COPY = {
  zh: {
    title: '指定人選與處理進度', pick: '指定工作者', add: '指定人選', picked: '已指定人選。',
    withdrawAsk: name => `確定撤回 ${name}？撤回後不會再安排面試或錄用，工作者資料與紀錄都會保留，之後仍可重新指定。`, withdrawn: '已撤回人選，可重新指定。',
  },
  en: {
    title: 'Designate candidates and manage progress', pick: 'Designate a worker', add: 'Designate candidate', picked: 'Candidate designated.',
    withdrawAsk: name => `Withdraw ${name}? No interview or hire will be arranged. The worker’s profile and records are kept, and the worker can be designated again.`, withdrawn: 'Candidate withdrawn. The worker can be designated again.',
  },
};

// onHired：錄用成功後通知父層跳到來台程序（第三輪第 5 項）；不傳就留在原地（如管理頁需求單列表）。
export default function HrOrderAssist({ order, assignments = [], routes = [], candidates = [], onChanged, onHired, asAdmin = false }) {
  const { lang } = useLanguage();
  const baseCopy = copyFor(COPY, lang);
  const copy = asAdmin ? { ...baseCopy, ...copyFor(ADMIN_COPY, lang) } : baseCopy;
  const [workers, setWorkers] = useState(null);
  const [workerId, setWorkerId] = useState('');
  const [times, setTimes] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [loadKey, setLoadKey] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const pickAllowed = orderAllowsPicking(order, assignments, routes, candidates);
  // 能挑選時直接載入人選清單；加入人選或換需求單（loadKey 變動）後重新載入。
  useEffect(() => {
    if (!pickAllowed) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/hr/order-assist?orderId=${Number(order.id)}`);
        const body = await response.json();
        if (cancelled) return;
        if (response.ok) { setWorkers(body.workers); setLoadFailed(false); }
        else { setLoadFailed(true); setMessage(body.error ? translateHrText(body.error, lang) : copy.failed); }
      } catch { if (!cancelled) { setLoadFailed(true); setMessage(copy.failed); } }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickAllowed, order.id, loadKey]);
  const flow = orderJourney(order, assignments, routes, candidates);
  if (!flow.actionable) return null;
  const pending = flow.candidates.filter(row => row.status !== 'passed' && row.status !== 'rejected');

  async function call(url, options) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(url, options);
      const body = await response.json();
      if (!response.ok) { setMessage(body.error ? translateHrText(body.error, lang) : copy.failed); return null; }
      return body;
    } catch { setMessage(copy.failed); return null; }
    finally { setBusy(false); }
  }
  const send = (method, payload) => call('/api/hr', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  async function done(text) { setMessage(text); setWorkers(null); setWorkerId(''); setLoadKey(key => key + 1); await onChanged?.(); }

  async function pickWorker() {
    if (await send('POST', { type: 'job-order-employer-candidate', orderId: order.id, workerId })) await done(copy.picked);
  }
  async function schedule(candidate) {
    const interviewAt = interviewInputToIso(times[candidate.id] ?? interviewIsoToInput(candidate.interview_at));
    if (!interviewAt) { setMessage(copy.badTime); return; }
    if (await send('PATCH', { type: 'job-order-candidate-interview', candidateId: candidate.id, status: 'scheduled', interviewAt })) await done(copy.scheduled);
  }
  async function decide(candidate, status) {
    const ask = status === 'passed' ? copy.hireAsk : copy.rejectAsk;
    if (!(await hrConfirm(ask(candidate.worker_name), { lang, confirmLabel: status === 'passed' ? copy.hire : copy.reject, danger: status !== 'passed' }))) return;
    const body = await send('PATCH', { type: 'job-order-candidate-interview', candidateId: candidate.id, status });
    if (body) {
      await done(status === 'passed' ? copy.hired : copy.rejected);
      if (status === 'passed') onHired?.(body);
    }
  }

  async function withdraw(candidate) {
    if (!(await hrConfirm(copy.withdrawAsk(candidate.worker_name), { lang, confirmLabel: copy.withdraw }))) return;
    if (await send('PATCH', { type: 'job-order-employer-withdraw', candidateId: candidate.id })) await done(copy.withdrawn);
  }
  async function cancelOrder() {
    if (!(await hrConfirm(copy.cancelAsk, { lang, confirmLabel: copy.cancelOrder }))) return;
    if (await send('PATCH', { type: 'job-order-employer-cancel', orderId: order.id })) await done(copy.cancelled);
  }
  const cancellable = canCancelOrder(order, flow.candidates.map(row => ({ ...row, job_order_id: order.id })));

  const stepLabel = index => translateHrText(MATCH_STEPS[index], lang);
  return <section className={styles.assist} aria-label={copy.title}>
    <div className={styles.head}><h4 className={styles.title}>{copy.title}</h4></div>
    <ol className={styles.steps} aria-label={copy.title}>
      {MATCH_STEPS.map((label, index) => <li key={label} className={index < flow.step ? styles.done : index === flow.step ? styles.current : ''} aria-current={index === flow.step ? 'step' : undefined}><span title={stepLabel(index)}>{stepLabel(index)}</span></li>)}
    </ol>
    {flow.next && <p className={styles.next}>{translateHrText(flow.next, lang)}</p>}
    {pending.map(candidate => <div key={candidate.id} className={styles.candidate}>
      <div className={styles.candidateHead}>
        <strong translate="no">{candidate.worker_name}</strong>
        <span className={`${styles.chip} ${candidate.status === 'scheduled' ? '' : styles.chipWarn}`}>{translateHrText(recommendationStatus(candidate), lang)}</span>
      </div>
      {interviewTimeLabel(candidate) && <small className={styles.hint}>{translateHrText(interviewTimeLabel(candidate), lang)}</small>}
      <div className={styles.row}>
        <label className={styles.field}>{copy.time}<input className={styles.input} type="datetime-local" value={times[candidate.id] ?? interviewIsoToInput(candidate.interview_at)} onChange={event => setTimes(current => ({ ...current, [candidate.id]: event.target.value }))} /></label>
        <button type="button" className={styles.btn} disabled={busy} onClick={() => void schedule(candidate)}>{copy.schedule}</button>
      </div>
      <div className={styles.actions}>
        <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy} onClick={() => void decide(candidate, 'passed')}>{copy.hire}</button>
        <button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => void decide(candidate, 'rejected')}>{copy.reject}</button>
        {canWithdrawCandidate(candidate) && <button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => void withdraw(candidate)}>{copy.withdraw}</button>}
      </div>
    </div>)}
    {pickAllowed && <div className={styles.pick}>
      <h5>{copy.pick}</h5>
      {workers === null ? (loadFailed
        ? <div className={styles.row}><button type="button" className={styles.btn} disabled={busy} onClick={() => { setLoadFailed(false); setMessage(''); setLoadKey(key => key + 1); }}>{copy.retry}</button></div>
        : <small className={styles.hint}>{copy.loading}</small>)
        : workers.length ? <div className={styles.row}>
          <select className={styles.select} aria-label={copy.choose} value={workerId} onChange={event => setWorkerId(event.target.value)}>
            <option value="">{copy.choose}</option>
            {workers.map(worker => <option key={worker.id} value={worker.id} translate="no">{`${worker.name} · ${worker.agency_name}`}</option>)}
          </select>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy || !workerId} onClick={() => void pickWorker()}>{copy.add}</button>
        </div> : <small className={styles.hint}>{copy.none}</small>}
    </div>}
    {cancellable && <div className={styles.actions}><button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => void cancelOrder()}>{copy.cancelOrder}</button></div>}
    {(busy || message) && <p role="status" className={styles.status}>{busy ? copy.busy : message}</p>}
  </section>;
}

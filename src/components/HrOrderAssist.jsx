"use client";

import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { translateHrText } from '@/lib/hr-translations';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { orderJourney, orderAllowsPicking } from '@/lib/hr-workflow';
import { recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import { interviewInputToIso, interviewIsoToInput, interviewTimeLabel } from '@/lib/hr-interview-time';

// 系統管理者／台灣仲介代雇主推進需求單：挑選人選 → 安排面試 → 錄用或未錄用。
const COPY = {
  zh: {
    title: '代雇主處理進度', pick: '挑選工作者', load: '載入可挑選的工作者', choose: '選擇工作者', add: '加入人選',
    none: '目前沒有符合條件的工作者（需工作類型相符、尚無案件，且菲律賓仲介已完成相互認證）。',
    time: '面試時間（台灣時間）', schedule: '儲存面試時間', hire: '錄用', reject: '未錄用',
    hireAsk: name => `確定代雇主錄用 ${name}？錄用後會建立正式申辦案件。請先取得雇主同意。`,
    rejectAsk: name => `確定代雇主將 ${name} 標記為未錄用？`,
    picked: '已加入人選。', scheduled: '面試時間已安排。', hired: '已錄用，案件已建立。', rejected: '已標記為未錄用。',
    badTime: '請選擇正確的面試日期與時間。', failed: '送出失敗，請稍後再試。', busy: '處理中…',
  },
  en: {
    title: 'Handle this order for the employer', pick: 'Pick a worker', load: 'Load available workers', choose: 'Select a worker', add: 'Add candidate',
    none: 'No eligible workers right now (job type must match, no existing case, and the Philippine agency must be mutually certified).',
    time: 'Interview time (Taiwan time)', schedule: 'Save interview time', hire: 'Hire', reject: 'Not hired',
    hireAsk: name => `Hire ${name} on the employer’s behalf? This creates a formal case. Get the employer’s consent first.`,
    rejectAsk: name => `Mark ${name} as not hired on the employer’s behalf?`,
    picked: 'Candidate added.', scheduled: 'Interview scheduled.', hired: 'Hired. The case has been created.', rejected: 'Marked as not hired.',
    badTime: 'Please choose a valid interview date and time.', failed: 'Could not submit. Please try again.', busy: 'Working…',
  },
};

export default function HrOrderAssist({ order, assignments = [], routes = [], candidates = [], onChanged }) {
  const { lang } = useLanguage();
  const copy = copyFor(COPY, lang);
  const [workers, setWorkers] = useState(null);
  const [workerId, setWorkerId] = useState('');
  const [times, setTimes] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const flow = orderJourney(order, assignments, routes, candidates);
  if (!flow.actionable) return null;
  const pickAllowed = orderAllowsPicking(order, assignments, routes, candidates);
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
  async function done(text) { setMessage(text); setWorkers(null); setWorkerId(''); await onChanged?.(); }

  async function loadWorkers() {
    const body = await call(`/api/hr/order-assist?orderId=${Number(order.id)}`);
    if (body) setWorkers(body.workers);
  }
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
    if (!(await hrConfirm(ask(candidate.worker_name), { lang }))) return;
    if (await send('PATCH', { type: 'job-order-candidate-interview', candidateId: candidate.id, status })) await done(status === 'passed' ? copy.hired : copy.rejected);
  }

  return <details style={{ marginTop: 10 }}>
    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{copy.title}</summary>
    {pending.map(candidate => <div key={candidate.id} style={{ display: 'grid', gap: 6, padding: '10px 0', borderBottom: '1px solid #e5e7eb' }}>
      <strong><span translate="no">{candidate.worker_name}</span> · {translateHrText(recommendationStatus(candidate), lang)}</strong>
      {interviewTimeLabel(candidate) && <small>{translateHrText(interviewTimeLabel(candidate), lang)}</small>}
      <label>{copy.time}<input type="datetime-local" value={times[candidate.id] ?? interviewIsoToInput(candidate.interview_at)} onChange={event => setTimes(current => ({ ...current, [candidate.id]: event.target.value }))} /></label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" disabled={busy} onClick={() => void schedule(candidate)}>{copy.schedule}</button>
        <button type="button" disabled={busy} onClick={() => void decide(candidate, 'passed')}>{copy.hire}</button>
        <button type="button" disabled={busy} onClick={() => void decide(candidate, 'rejected')}>{copy.reject}</button>
      </div>
    </div>)}
    {pickAllowed && <div style={{ display: 'grid', gap: 6, paddingTop: 10 }}>
      <strong>{copy.pick}</strong>
      {workers === null ? <button type="button" disabled={busy} onClick={() => void loadWorkers()}>{copy.load}</button>
        : workers.length ? <>
          <select aria-label={copy.choose} value={workerId} onChange={event => setWorkerId(event.target.value)}>
            <option value="">{copy.choose}</option>
            {workers.map(worker => <option key={worker.id} value={worker.id} translate="no">{`${worker.name} · ${worker.agency_name}`}</option>)}
          </select>
          <button type="button" disabled={busy || !workerId} onClick={() => void pickWorker()}>{copy.add}</button>
        </> : <small>{copy.none}</small>}
    </div>}
    {(busy || message) && <p role="status">{busy ? copy.busy : message}</p>}
  </details>;
}

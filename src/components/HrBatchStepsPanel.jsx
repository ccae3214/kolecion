"use client";

// 跨案件批次步驟（第四輪第 10 項）：整班 OEC／整批入境登錄——勾選多個案件，
// 同一步驟＋日期一次套用（後端 application-steps-batch 單交易、逐案權限檢查）。
import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { BATCH_STEP_KEYS } from '@/lib/hr-batch-ops';

const STEP_LABELS = {
  oec: { zh: 'OEC（當日可領）', en: 'OEC', tl: 'OEC' },
  visa: { zh: 'VISA（簽證）', en: 'Visa', tl: 'Visa' },
  pdos: { zh: 'PDOS 台灣文化講習', en: 'PDOS', tl: 'PDOS' },
  ticket: { zh: '機票／出境', en: 'Ticket / departure', tl: 'Tiket / pag-alis' },
  expected_entry: { zh: '預定入境', en: 'Expected arrival', tl: 'Inaasahang pagdating' },
  actual_entry: { zh: '實際入境', en: 'Actual arrival', tl: 'Aktwal na pagdating' },
};
const COPY = {
  zh: { title: '跨案件批次步驟', hint: '勾選案件後選步驟與完成日期，一次套用到整批（例如整班 OEC、整批入境登錄）。',
    date: '完成日期', apply: n => `套用到 ${n} 件案件`, applying: '套用中…',
    done: (ok, failed) => `已套用 ${ok} 件${failed ? `，${failed} 件無法套用（權限或已結案）` : ''}。`,
    needDate: '請填寫完成日期。', needCases: '請先勾選案件。' },
  en: { title: 'Batch steps across cases', hint: 'Tick cases, pick a step and completion date, and apply to the whole batch (e.g. class-wide OEC or group arrival).',
    date: 'Completion date', apply: n => `Apply to ${n} case(s)`, applying: 'Applying…',
    done: (ok, failed) => `Applied to ${ok} case(s)${failed ? `; ${failed} could not be applied (permission or closed)` : ''}.`,
    needDate: 'Please enter a completion date.', needCases: 'Please tick at least one case.' },
  tl: { title: 'Batch na hakbang sa maraming kaso', hint: 'Lagyan ng tsek ang mga kaso, pumili ng hakbang at petsa ng pagkumpleto, at i-apply sa buong batch (hal. OEC ng buong klase o sabay-sabay na pagdating).',
    date: 'Petsa ng pagkumpleto', apply: n => `I-apply sa ${n} kaso`, applying: 'Ina-apply…',
    done: (ok, failed) => `Na-apply sa ${ok} kaso${failed ? `; ${failed} ang hindi na-apply (permiso o sarado na)` : ''}.`,
    needDate: 'Ilagay ang petsa ng pagkumpleto.', needCases: 'Lagyan muna ng tsek ang kahit isang kaso.' },
};

export default function HrBatchStepsPanel({ cases = [], onChanged }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [selected, setSelected] = useState({});
  const [stepKey, setStepKey] = useState('oec');
  const [completedOn, setCompletedOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const openCases = (cases || []).filter(item => item.status !== 'closed');
  const caseIds = openCases.filter(item => selected[item.id]).map(item => Number(item.id));
  if (!openCases.length) return null;

  async function apply() {
    if (busy) return;
    if (!caseIds.length) { setMessage(t.needCases); return; }
    if (!completedOn) { setMessage(t.needDate); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'application-steps-batch', caseIds, stepKey, completedOn }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '套用失敗');
      setMessage(t.done(body.done || 0, body.failed || 0));
      setSelected({});
      if (onChanged) await onChanged();
    } catch (error) {
      setMessage(error.message);
    } finally { setBusy(false); }
  }

  return <details className="hr-batch-steps">
    <summary>{t.title}</summary>
    <p>{t.hint}</p>
    <div className="hr-batch-steps-cases">
      {openCases.map(item => <label key={item.id}>
        <input type="checkbox" checked={!!selected[item.id]} disabled={busy}
          onChange={event => setSelected(current => ({ ...current, [item.id]: event.target.checked }))} />
        {[item.case_number, item.worker_name, item.employer_name].filter(Boolean).join(' · ')}
      </label>)}
    </div>
    <div className="hr-batch-steps-row">
      <select value={stepKey} disabled={busy} onChange={event => setStepKey(event.target.value)} aria-label={t.title}>
        {BATCH_STEP_KEYS.map(key => <option key={key} value={key}>{copyFor(STEP_LABELS[key], lang)}</option>)}
      </select>
      <label>{t.date}<input type="date" value={completedOn} disabled={busy} onChange={event => setCompletedOn(event.target.value)} /></label>
      <button type="button" disabled={busy || !caseIds.length} onClick={() => void apply()}>
        {busy ? t.applying : t.apply(caseIds.length)}
      </button>
    </div>
    {message && <p role="status">{message}</p>}
  </details>;
}

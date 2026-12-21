"use client";

// 進度多步一次儲存（第三輪第 9 項）：勾選多個步驟、套同一個日期、一次儲存。
// 同一天辦好 3 步以前要逐歩開—填—存 12 下，現在勾 3 步＋選日期＋儲存。
// 勾選框在各步驟列上（呼叫端渲染），這裡是日期＋今天快捷＋儲存列。
// 儲存走呼叫端 onSaveBatch(entries)，entries 為 [{ step, startedOn, completedOn, note }]；
// 單日期步驟套 completedOn，雙日期步驟套 completedOn 並保留原本的 startedOn。
import { useState } from 'react';
import { batchStepEntries } from '@/lib/hr-worker-progress';
import styles from './HrStepBatchBar.module.css';
import { taipeiTodayText } from '@/components/HrStepDateFields';

export default function HrStepBatchBar({ selectedSteps, busy = false, onSaveBatch, onClear, t = text => text }) {
  const [date, setDate] = useState('');
  if (!selectedSteps.length) return null;
  return <div className={styles.bar} role="group" aria-label={t('多步一次儲存')}>
    <strong>{t('已勾選')} {selectedSteps.length} {t('步')}</strong>
    <label>{t('套用日期')}
      <input type="date" value={date} disabled={busy} onChange={event => setDate(event.target.value)} />
    </label>
    <button type="button" disabled={busy} onClick={() => setDate(taipeiTodayText())}>{t('今天')}</button>
    <button type="button" disabled={busy || !date}
      onClick={async () => { if (await onSaveBatch(batchStepEntries(selectedSteps, date))) { setDate(''); onClear?.(); } }}>
      {busy ? t('儲存中…') : t('一次儲存')}
    </button>
    <button type="button" disabled={busy} onClick={onClear}>{t('清除勾選')}</button>
  </div>;
}

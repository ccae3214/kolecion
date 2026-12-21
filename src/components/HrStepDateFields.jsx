"use client";

// 進度步驟日期欄位的共用元件（第三輪第 9 項，4 套進度表單收斂）：
// 來台程序（HrProcessRoutes）、工作者進度頁（HrWorkerProgress）、進度 modal
// 都用這一份欄位定義——單日期／雙日期、日期名稱、detail 欄位、備註一致，
// 不再各寫一份（以前 modal 有自己的單日期清單，與其他入口對不起來）。
// 每個日期欄位附「今天」快捷鈕。欄位 name 維持 startedOn／completedOn／
// note／detail，父層 FormData 讀法不變。
import { useState } from 'react';
import { SINGLE_DATE_STEPS, STEP_DATE_LABELS, STEP_DETAILS, STEP_PAIR_LABELS } from '@/lib/hr-worker-progress';
import { AUTO_SOURCE_LABELS } from '@/lib/hr-worker-progress-auto';
import styles from './HrStepDateFields.module.css';

export const taipeiTodayText = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const day = value => (value ? String(value).slice(0, 10) : '');

function DateField({ label, name, value, onChange, disabled, t, todayLabel }) {
  return <label>{t(label)}
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input type="date" name={name} value={value} disabled={disabled}
        onChange={event => onChange(event.target.value)} />
      {!disabled && <button type="button" onClick={() => onChange(taipeiTodayText())}>{todayLabel}</button>}
    </span>
  </label>;
}

// t：翻譯函式（預設原樣，靠外層字典翻譯）；noteMode：'input' 顯示備註欄、
// 'hidden' 只帶原值不顯示（工作者進度頁原本的行為）、'none' 不帶。
export default function HrStepDateFields({ step, disabled = false, t = text => text, noteMode = 'input', notePlaceholder = '狀態／備註' }) {
  const [startedOn, setStartedOn] = useState(day(step.started_on));
  const [completedOn, setCompletedOn] = useState(day(step.completed_on));
  const single = SINGLE_DATE_STEPS.has(step.step_key);
  const detail = STEP_DETAILS[step.step_key];
  const training = step.step_key === 'training';
  const [startLabel, endLabel] = STEP_PAIR_LABELS[step.step_key]
    || (training ? ['訓練開始日', '訓練完成日'] : ['辦件／開始日', '完成／出件日']);
  const todayLabel = t('今天');
  return <>
    {step.auto_source && (
      <p className={styles.autoNote}>
        <span>{t('自動帶入')}</span> {t(AUTO_SOURCE_LABELS[step.auto_source] || '依系統資料自動帶入')} · {t('按「儲存」可改為手動記錄，也可以直接修改日期。')}
      </p>
    )}
    {single
      ? <DateField label={STEP_DATE_LABELS[step.step_key] || '辦理日期'} name="completedOn"
          value={completedOn} onChange={setCompletedOn} disabled={disabled} t={t} todayLabel={todayLabel} />
      : <>
          <DateField label={startLabel} name="startedOn" value={startedOn}
            onChange={setStartedOn} disabled={disabled} t={t} todayLabel={todayLabel} />
          <DateField label={endLabel} name="completedOn" value={completedOn}
            onChange={setCompletedOn} disabled={disabled} t={t} todayLabel={todayLabel} />
        </>}
    {detail && (
      <label>{t(detail.label)}
        {detail.type === 'select' ? (
          <select name="detail" defaultValue={step.detail || ''} disabled={disabled}>
            <option value="">{t('尚未選擇')}</option>
            {detail.options.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        ) : <input name="detail" maxLength={detail.maxLength} defaultValue={step.detail || ''} disabled={disabled} />}
      </label>
    )}
    {noteMode === 'input' && <input className="step-compact-note-input" name="note" placeholder={t(notePlaceholder)} defaultValue={step.note || ''} disabled={disabled} />}
    {noteMode === 'hidden' && <input type="hidden" name="note" defaultValue={step.note || ''} />}
  </>;
}

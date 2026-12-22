"use client";

// 預檢通過批次核准的操作列（第三輪第 8 項）：勾選在各文件卡上（只有 OCR 預檢
// 通過的待審文件能勾），這裡顯示已勾份數、全選預檢通過與一次核准。
// 核准／退回走後端 review-batch 單交易（第四輪第 10 項，呼叫端實作），權限不放寬；儲存中整列 disabled 防連點。
import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import styles from './HrDocumentBatchUpload.module.css';

const COPY = {
  zh: {
    lead: n => `OCR 預檢通過 ${n} 份，可勾選後一次核准；預檢有警告的文件請逐份看。`,
    selectAll: '全選預檢通過', clear: '清除勾選',
    approve: n => `批次核准 ${n} 份`, approving: '核准中…',
    returnBatch: n => `批次退回 ${n} 份`, returning: '退回中…', reason: '退回原因（必填）', confirmReturn: '確認批次退回', cancel: '取消',
  },
  en: {
    lead: n => `${n} document(s) passed the OCR pre-check. Tick them to approve in one go; documents with pre-check warnings still need individual review.`,
    selectAll: 'Select all pre-check passed', clear: 'Clear selection',
    approve: n => `Approve ${n} document(s)`, approving: 'Approving…',
    returnBatch: n => `Return ${n} document(s)`, returning: 'Returning…', reason: 'Return reason (required)', confirmReturn: 'Confirm batch return', cancel: 'Cancel',
  },
  tl: {
    lead: n => `${n} dokumento ang pumasa sa OCR pre-check. Lagyan ng tsek para aprubahan nang sabay; ang mga may babala sa pre-check ay kailangang suriin isa-isa.`,
    selectAll: 'Piliin lahat ng pumasa sa pre-check', clear: 'Alisin ang mga tsek',
    approve: n => `Aprubahan ang ${n} dokumento`, approving: 'Inaaprubahan…',
    returnBatch: n => `Ibalik ang ${n} dokumento`, returning: 'Ibinabalik…', reason: 'Dahilan ng pagbalik (kailangan)', confirmReturn: 'Kumpirmahin ang batch na pagbalik', cancel: 'Kanselahin',
  },
};

export default function HrDocumentBatchApprove({ candidateCount, selectedCount, approveCount, busy = false, onSelectAll, onClear, onApprove, onReturn }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  if (!candidateCount && !selectedCount) return null;
  return <div className={styles.wrap} role="group" aria-label={t.approve(selectedCount)}>
    <p className={styles.lead}>{t.lead(candidateCount)}</p>
    <div className={styles.row}>
      <button type="button" className={styles.remove} disabled={busy} onClick={onSelectAll}>{t.selectAll}</button>
      {selectedCount > 0 && <button type="button" className={styles.remove} disabled={busy} onClick={onClear}>{t.clear}</button>}
      <button type="button" className={styles.upload} disabled={busy || !(approveCount ?? selectedCount)} onClick={onApprove}>
        {busy ? t.approving : t.approve(approveCount ?? selectedCount)}
      </button>
      {onReturn && <button type="button" className={styles.remove} disabled={busy || !selectedCount}
        onClick={() => setReturning(current => !current)}>{t.returnBatch(selectedCount)}</button>}
    </div>
    {onReturn && returning && <div className={styles.row}>
      <label>{t.reason}<input value={reason} maxLength={1000} disabled={busy}
        onChange={event => setReason(event.target.value)} /></label>
      <button type="button" className={styles.upload} disabled={busy || !reason.trim()}
        onClick={async () => { if (await onReturn(reason.trim())) { setReturning(false); setReason(''); } }}>
        {busy ? t.returning : t.confirmReturn}
      </button>
      <button type="button" className={styles.remove} disabled={busy} onClick={() => setReturning(false)}>{t.cancel}</button>
    </div>}
  </div>;
}

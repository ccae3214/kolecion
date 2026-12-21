"use client";

// 預檢通過批次核准的操作列（第三輪第 8 項）：勾選在各文件卡上（只有 OCR 預檢
// 通過的待審文件能勾），這裡顯示已勾份數、全選預檢通過與一次核准。
// 核准仍逐份走既有 review API（呼叫端實作），權限不放寬；儲存中整列 disabled 防連點。
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import styles from './HrDocumentBatchUpload.module.css';

const COPY = {
  zh: {
    lead: n => `OCR 預檢通過 ${n} 份，可勾選後一次核准；預檢有警告的文件請逐份看。`,
    selectAll: '全選預檢通過', clear: '清除勾選',
    approve: n => `批次核准 ${n} 份`, approving: '核准中…',
  },
  en: {
    lead: n => `${n} document(s) passed the OCR pre-check. Tick them to approve in one go; documents with pre-check warnings still need individual review.`,
    selectAll: 'Select all pre-check passed', clear: 'Clear selection',
    approve: n => `Approve ${n} document(s)`, approving: 'Approving…',
  },
  tl: {
    lead: n => `${n} dokumento ang pumasa sa OCR pre-check. Lagyan ng tsek para aprubahan nang sabay; ang mga may babala sa pre-check ay kailangang suriin isa-isa.`,
    selectAll: 'Piliin lahat ng pumasa sa pre-check', clear: 'Alisin ang mga tsek',
    approve: n => `Aprubahan ang ${n} dokumento`, approving: 'Inaaprubahan…',
  },
};

export default function HrDocumentBatchApprove({ candidateCount, selectedCount, busy = false, onSelectAll, onClear, onApprove }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  if (!candidateCount) return null;
  return <div className={styles.wrap} role="group" aria-label={t.approve(selectedCount)}>
    <p className={styles.lead}>{t.lead(candidateCount)}</p>
    <div className={styles.row}>
      <button type="button" className={styles.remove} disabled={busy} onClick={onSelectAll}>{t.selectAll}</button>
      {selectedCount > 0 && <button type="button" className={styles.remove} disabled={busy} onClick={onClear}>{t.clear}</button>}
      <button type="button" className={styles.upload} disabled={busy || !selectedCount} onClick={onApprove}>
        {busy ? t.approving : t.approve(selectedCount)}
      </button>
    </div>
  </div>;
}

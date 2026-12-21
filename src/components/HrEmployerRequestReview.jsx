"use client";

import { useState } from 'react';
import styles from './HrManagement.module.css';
import { useLanguage } from '@/context/LanguageContext';
import { translateHrText } from '@/lib/hr-translations';
import { hrConfirm } from '@/components/HrConfirmDialog';

// 台灣仲介在「會員帳號」頁審核申請加入自己仲介的新雇主。
export default function HrEmployerRequestReview({ requests = [], update, saving }) {
  const { lang } = useLanguage();
  const [busyId, setBusyId] = useState(null);
  async function decide(row, decision) {
    if (decision === 'reject' && !(await hrConfirm(translateHrText('確定拒絕這位雇主的申請？申請會被移除，對方會收到未通過通知。', lang), { lang, confirmLabel: translateHrText('拒絕申請', lang) }))) return;
    setBusyId(row.id);
    try { await update({ type: 'employer-request-review', id: row.id, decision }); }
    finally { setBusyId(null); }
  }
  const when = value => value ? new Date(value).toLocaleDateString(lang === 'zh' ? 'zh-TW' : 'en-US') : '—';
  return <section className={styles.panel} data-testid="employer-request-review">
    <div className={styles.panelHeader}><div><h2>待審核的新雇主</h2><p>這些雇主已登入並申請加入貴仲介。核准後即成為貴仲介的雇主，可使用雇主功能與建立需求單；拒絕後申請會被移除，對方會收到未通過通知。</p></div><span className={styles.rowCount}>{requests.length}</span></div>
    {requests.length ? <div className={styles.tableWrap}><table><thead><tr><th>雇主</th><th>登入 Email</th><th>申請時間</th><th>操作</th></tr></thead><tbody>{requests.map(row => <tr key={row.id}>
      <td><strong>{row.display_name}</strong></td><td>{row.email || 'LINE 登入'}</td><td>{when(row.created_at)}</td>
      <td><div className={styles.rowActions}>
        <button type="button" className={styles.smallButton} disabled={saving || busyId === row.id} onClick={() => decide(row, 'approve')}>核准</button>
        <button type="button" className={styles.smallButton} disabled={saving || busyId === row.id} onClick={() => decide(row, 'reject')}>拒絕</button>
      </div></td></tr>)}</tbody></table></div> : <p className={styles.formHint}>目前沒有待審核的新雇主。</p>}
  </section>;
}

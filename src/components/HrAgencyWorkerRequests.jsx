"use client";

import { useCallback, useEffect, useState } from 'react';
import styles from './HrAgencyWorkerRequests.module.css';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { useLanguage } from '@/context/LanguageContext';
import { translateHrText } from '@/lib/hr-translations';

const dateText = value => (value ? new Date(value).toLocaleDateString('zh-TW') : '—');

// 菲律賓仲介審核「選了自己仲介」的新進工作者。核准後該帳號成為工作者，退回則刪除申請並通知對方。
// agencyId：系統管理者在管理後台代特定菲律賓仲介審核時指定；一般會員不用給。
export default function HrAgencyWorkerRequests({ onChanged, agencyId = null }) {
  const { lang } = useLanguage();
  const t = text => translateHrText(text, lang);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState(null);
  const agencyQuery = agencyId ? `agencyId=${encodeURIComponent(agencyId)}` : '';

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/agency-worker-requests${agencyQuery ? `?${agencyQuery}` : ''}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '無法讀取新進工作者申請。');
      setRows(body.rows || []);
      setError('');
    } catch (err) { setError(err.message); setRows(current => current || []); }
  }, [agencyQuery]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（掛載時載入）
  useEffect(() => { void load(); }, [load]);

  async function review(row, action) {
    const name = row.name || row.email || `#${row.id}`;
    const confirmed = await hrConfirm(
      t(action === 'approve' ? `核准「${name}」成為你的工作者？核准後對方可以開始填寫履歷與上傳文件。` : `退回「${name}」的申請？對方的註冊會被移除並收到通知，之後可重新註冊。`),
      { lang, confirmLabel: t(action === 'approve' ? '核准' : '退回申請') },
    );
    if (!confirmed) return;
    setBusyId(row.id); setError(''); setMessage('');
    try {
      const response = await fetch('/api/hr/agency-worker-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(agencyId ? { id: row.id, action, agencyId } : { id: row.id, action }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '操作失敗。');
      setMessage(action === 'approve' ? '已核准，這位工作者已加入你的工作者名單。' : '已退回申請。');
      await load();
      if (onChanged) await onChanged();
    } catch (err) { setError(err.message); await load(); }
    finally { setBusyId(null); }
  }

  if (rows && !rows.length && !error && !message) return null;
  return <section className={styles.panel} aria-label={t('新進工作者待審核')}>
    <h2>{t('新進工作者待審核')}</h2>
    <p className={styles.lead}>{t('以下是註冊時選了你的機構、等待你確認的人。核准後才會成為你的工作者。')}</p>
    {error && <p className={styles.error} role="alert">{t(error)}</p>}
    {message && <p className={styles.success} role="status">{t(message)}</p>}
    {rows === null ? <p className={styles.empty}>{t('讀取中…')}</p> : <ul className={styles.list}>{rows.map(row => <li className={styles.item} key={row.id}>
      <span className={styles.itemMain}>
        <strong>{row.name || t('（未填姓名）')}</strong>
        <small>{[row.email, row.login === 'line' ? t('LINE 登入') : t('Google 登入'), `${t('申請日期')} ${dateText(row.createdAt)}`].filter(Boolean).join(' · ')}</small>
      </span>
      <span className={styles.actions}>
        <button type="button" className={styles.approve} disabled={busyId === row.id} onClick={() => void review(row, 'approve')}>{t('核准')}</button>
        <button type="button" className={styles.reject} disabled={busyId === row.id} onClick={() => void review(row, 'reject')}>{t('退回')}</button>
      </span>
    </li>)}</ul>}
  </section>;
}

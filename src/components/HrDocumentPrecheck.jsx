'use client';
// 文件最新一版的 OCR 預檢提示。只提示、不決定：核准或退回仍由審核人員按。
// 預檢還在跑時，每 5 秒查一次（最多 3 分鐘），跑完就直接更新，不必重新整理頁面。
import { useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { precheckDisclaimer, precheckFindingText, precheckTitle } from '@/lib/hr-document-precheck-text';
import styles from './HrDocumentPrecheck.module.css';

const POLL_MS = 5000;
const POLL_LIMIT = 36;
const ORDER = { warn: 0, info: 1, pass: 2 };
const ICONS = { warn: '!', info: '?', pass: '✓' };

export default function HrDocumentPrecheck({ submissionId, check: initial, audience = 'reviewer' }) {
  const { lang } = useLanguage();
  // 輪詢拿到的結果只套用在同一個版本；換了版本（重新上傳）就回到父層傳入的資料
  const [polled, setPolled] = useState(null);
  const check = polled && polled.submissionId === submissionId ? polled.check : initial || null;
  const pending = check?.status === 'pending' || check?.status === 'running';
  useEffect(() => {
    if (!pending || !submissionId) return undefined;
    let stopped = false; let tries = 0; let timer;
    const poll = async () => {
      tries += 1;
      try {
        const response = await fetch(`/api/hr/documents/${submissionId}/precheck`, { cache: 'no-store' });
        if (response.ok) {
          const body = await response.json();
          if (!stopped && body.precheck) setPolled({ submissionId, check: body.precheck });
          if (body.precheck && !['pending', 'running'].includes(body.precheck.status)) return;
        }
      } catch {}
      if (!stopped && tries < POLL_LIMIT) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [pending, submissionId]);

  if (!check) return null;
  const findings = [...(check.findings || [])].sort((a, b) => (ORDER[a.level] ?? 3) - (ORDER[b.level] ?? 3));
  // 工作者只在有需要處理的提示時才看到這個區塊
  if (audience === 'worker' && !pending && !findings.length) return null;
  const tone = pending ? 'pending' : check.level || 'info';
  return (
    <section className={`${styles.box} ${styles[`tone_${tone}`]}`} aria-live="polite">
      <header className={styles.head}>
        <strong>{precheckTitle(check, lang, audience)}</strong>
        {audience === 'reviewer' && !pending && <small>{precheckDisclaimer(lang)}</small>}
      </header>
      {!pending && findings.length > 0 && (
        <ul className={styles.list}>
          {findings.map((finding, index) => (
            <li key={`${finding.code}-${index}`} className={styles[`item_${finding.level}`]}>
              <span className={styles.icon} aria-hidden="true">{ICONS[finding.level] || '•'}</span>
              <span>{precheckFindingText(finding, lang, audience)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

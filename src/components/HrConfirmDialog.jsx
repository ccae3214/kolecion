'use client';

// 站內確認框，取代 window.confirm：部分 App 內瀏覽器、內嵌瀏覽器會把原生確認框直接當成「取消」，按了刪除沒有任何反應。
// 用法：if (!(await hrConfirm(translateHrText('確定刪除？', lang), { lang }))) return;
// 確認框掛在 document.body 上（不在會員頁的翻譯範圍內），所以訊息要先翻好再傳進來。
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle } from 'lucide-react';
import { pickLang } from '@/lib/language';
import styles from './HrConfirmDialog.module.css';

let host = null;
let root = null;
let pending = null;

export function hrConfirm(message, { lang = 'zh', confirmLabel = '', danger = true } = {}) {
  if (typeof document === 'undefined') return Promise.resolve(false);
  if (!host) {
    host = document.createElement('div');
    host.setAttribute('data-hr-confirm-root', '');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  pending?.(false); // 同時只開一個；舊的視為取消
  return new Promise(resolve => {
    const finish = value => {
      if (pending !== finish) return;
      pending = null;
      root.render(null);
      resolve(value);
    };
    pending = finish;
    root.render(<HrConfirmDialog key={Date.now()} message={String(message ?? '')} lang={lang} confirmLabel={confirmLabel} danger={danger} onFinish={finish} />);
  });
}

function HrConfirmDialog({ message, lang, confirmLabel, danger, onFinish }) {
  const confirmRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    confirmRef.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const cancelText = pickLang(lang, '取消', 'Cancel', 'Kanselahin');
  const confirmText = confirmLabel || pickLang(lang, '確定', 'Confirm', 'Kumpirmahin');
  return <div className={styles.backdrop} lang={lang === 'zh' ? 'zh-Hant' : lang === 'tl' ? 'fil' : 'en'} onMouseDown={event => { if (event.target === event.currentTarget) onFinish(false); }}>
    <section className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="hr-confirm-message"
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); onFinish(false); return; }
        if (event.key !== 'Tab') return;
        const items = [...event.currentTarget.querySelectorAll('button')];
        const first = items[0]; const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}>
      {danger && <span className={styles.icon} aria-hidden="true"><AlertTriangle size={22} /></span>}
      <p id="hr-confirm-message" className={styles.message}>{message}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.cancel} onClick={() => onFinish(false)}>{cancelText}</button>
        <button type="button" ref={confirmRef} className={danger ? styles.danger : styles.primary} onClick={() => onFinish(true)}>{confirmText}</button>
      </div>
    </section>
  </div>;
}

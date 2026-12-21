"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HrLanguageTools } from '@/lib/hr-translations';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { LOGIN_COPY, languageFromBrowser } from '@/lib/hr-login-copy';
import styles from '../login/login.module.css';

// 重設密碼頁：從信件連結（/hr/reset-password?token=…）進來設定新密碼。
// token 只讀進 state 送 API，不寫進 log；設定完成後導回登入頁用新密碼登入（不自動登入）。
export default function HrResetPasswordPage() {
  const { lang, setLang } = useLanguage();
  const text = copyFor(LOGIN_COPY, lang);
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 讀取網址 token，需在掛載時同步進 state
    setToken(params.get('token') || '');
    // 還沒選過語言時依瀏覽器語言預設（不寫入紀錄，手動切換才記住）。
    let saved = null;
    try { saved = window.localStorage.getItem('language'); } catch { /* 無法讀取就用瀏覽器語言 */ }
    if (!saved && !params.get('lang')) setLang(languageFromBrowser(window.navigator.languages), { persist: false });
  }, [setLang]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password.length < 10) { setError(text.resetTooShort); return; }
    if (password !== confirm) { setError(text.resetMismatch); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/hr/password-reset/confirm', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, confirm }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        setDone(true);
        setPassword('');
        setConfirm('');
        return;
      }
      setError(data.error === 'invalid-token' ? text.resetInvalid
        : data.error === 'too-short' ? text.resetTooShort
        : data.error === 'too-long' ? text.resetTooLong
        : data.error === 'mismatch' ? text.resetMismatch
        : text.resetFailed);
    } catch {
      setError(text.resetFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page} translate="no"><HrLanguageTools />
      <aside className={styles.brandPanel} aria-hidden="true">
        <div className={styles.logo}><span className={styles.logoMark}>K</span><div className={styles.logoText}><strong>{text.brandName}</strong><span>KOLECION HR</span></div></div>
        <div className={styles.hero}>
          <h2>{text.heroTitleA}<br />{text.heroTitleB}</h2>
          <p>{text.heroBody}</p>
        </div>
        <div className={styles.foot}>{text.brandFoot}</div>
      </aside>
      <div className={styles.formSide}>
        <section className={styles.card}>
          <p className={styles.eyebrow}>KOLECION HR</p>
          <h1>{text.resetTitle}</h1>
          <p className={styles.lead}>{text.resetLead}</p>
          {done ? <>
            <p role="status" className={styles.notice}>{text.resetDone}</p>
            <Link href="/hr/login" className={`${styles.btn} ${styles.submit}`}>{text.backToLogin}</Link>
          </> : <form onSubmit={submit} className={styles.form}>
            <label className={styles.field}>{text.newPasswordLabel}
              <input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={event => setPassword(event.target.value)} aria-invalid={Boolean(error)} />
            </label>
            <label className={styles.field}>{text.confirmPasswordLabel}
              <input type="password" autoComplete="new-password" required minLength={10} value={confirm} onChange={event => setConfirm(event.target.value)} aria-invalid={Boolean(error)} />
            </label>
            {error && <p role="alert" className={styles.inlineError}>{error}</p>}
            <button type="submit" disabled={busy} className={`${styles.btn} ${styles.submit}`}>{busy ? text.resetSaving : text.resetSubmit}</button>
            <Link href="/hr/login" className={styles.textLink}>{text.backToLogin}</Link>
          </form>}
        </section>
        <p className={styles.legal}><a href="/privacy">{text.privacy}</a></p>
      </div>
    </main>
  );
}

"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { getProviders, signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { HrLanguageTools } from '@/lib/hr-translations';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { LOGIN_COPY, languageFromBrowser } from '@/lib/hr-login-copy';
import { HANDOFF_COPY } from '@/lib/hr-line-handoff-copy';
import { isMobileDevice, lineLoginMode } from '@/lib/hr-line-login-mode';
import { ClipboardCheck, FileText, MessagesSquare, MessageCircle } from 'lucide-react';
import styles from './login.module.css';

// 桌面 App 登入 LINE 到一半的交接單（App 被系統回收再開啟時用來接續；10 分鐘後作廢）。
const HANDOFF_STORAGE_KEY = 'kolecion:line-handoff';
const HANDOFF_STORAGE_TTL_MS = 10 * 60 * 1000;
const readSavedHandoff = () => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HANDOFF_STORAGE_KEY) || 'null');
    if (saved?.state && saved?.secret && Date.now() - saved.at < HANDOFF_STORAGE_TTL_MS) return { state: saved.state, secret: saved.secret, status: 'pending', error: '' };
  } catch { /* 讀不到就當作沒有 */ }
  return null;
};
const saveHandoff = ({ state, secret }) => { try { window.localStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify({ state, secret, at: Date.now() })); } catch { /* 無痕模式等無法儲存時，只是少了接續功能 */ } };
const clearSavedHandoff = () => { try { window.localStorage.removeItem(HANDOFF_STORAGE_KEY); } catch { /* 同上 */ } };

// 電腦版按下 LINE 登入的時間：LINE 網頁登入若在別的視窗／分頁完成（cookie 與瀏覽器共用），
// 回到這個視窗時用它判斷要不要檢查登入狀態；10 分鐘後作廢。
const WEB_LOGIN_KEY = 'kolecion:line-web-login';
const WEB_LOGIN_TTL_MS = 10 * 60 * 1000;

export default function HrLoginPage() {
  const router = useRouter();
  const { lang, setLang } = useLanguage();
  const text = copyFor(LOGIN_COPY, lang);
  const handoffText = copyFor(HANDOFF_COPY, lang);
  const [standalone, setStandalone] = useState(false); // 只有「手機的桌面圖示 App」才是 true（走交接單）
  const [desktop, setDesktop] = useState(false); // 電腦（瀏覽器或桌面 App）：LINE 直接在這個視窗做網頁登入
  const [handoff, setHandoff] = useState(null); // { state, secret, status: pending | ready | expired, error }
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffCode, setHandoffCode] = useState('');
  const [handoffWebUrl, setHandoffWebUrl] = useState('');
  const autoFinishedFor = useRef('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotError, setForgotError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [registerMode, setRegisterMode] = useState(false);
  const [authError, setAuthError] = useState('');
  const [providers, setProviders] = useState({});
  const [providerLoading, setProviderLoading] = useState(true);
  const [providerError, setProviderError] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    setRegisterMode(params.get('register') === '1');
    setAuthError(params.get('error') || '');
    // 還沒選過語言（localStorage 無紀錄、網址沒帶 ?lang=）時依瀏覽器語言預設，
    // 不寫入紀錄；手動切換語言才記住（LanguageSwitch 會存 localStorage）。
    let savedLang = null;
    try { savedLang = window.localStorage.getItem('language'); } catch { /* 無法讀取就用瀏覽器語言 */ }
    if (!savedLang && !params.get('lang')) setLang(languageFromBrowser(window.navigator.languages), { persist: false });
  }, [setLang]);

  // 從手機桌面圖示開啟時（standalone），LINE 驗證會在另一個瀏覽器完成、cookie 不互通，
  // 所以改走「交接單 + 確認碼」流程；電腦（瀏覽器或桌面 App）與手機的一般瀏覽器分頁，直接在同一個視窗做 LINE 網頁登入。
  useEffect(() => {
    const isStandalone = Boolean(window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
    const device = { userAgent: window.navigator.userAgent, maxTouchPoints: window.navigator.maxTouchPoints };
    const useHandoff = lineLoginMode({ standalone: isStandalone, ...device }) === 'handoff';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    setStandalone(useHandoff);
    setDesktop(!isMobileDevice(device));
    if (useHandoff) {
      const saved = readSavedHandoff();
      if (saved) setHandoff(saved); else clearSavedHandoff();
    } else clearSavedHandoff();
  }, []);

  // 電腦版：LINE 網頁登入如果是在別的視窗／分頁完成的，回到這個視窗時直接進入系統。
  useEffect(() => {
    if (!desktop) return undefined;
    let active = true;
    const started = () => { try { return Date.now() - Number(window.localStorage.getItem(WEB_LOGIN_KEY) || 0) < WEB_LOGIN_TTL_MS; } catch { return false; } };
    const check = async () => {
      if (!started()) return;
      try {
        const response = await fetch('/api/auth/session', { cache: 'no-store' });
        const data = await response.json().catch(() => null);
        if (active && data?.user) {
          try { window.localStorage.removeItem(WEB_LOGIN_KEY); } catch { /* 同上 */ }
          router.replace('/');
        }
      } catch { /* 暫時連不上：下次回到這個視窗再查 */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', onVisible); };
  }, [desktop, router]);

  const handoffState = handoff?.state;
  const handoffSecret = handoff?.secret;
  const handoffStatus = handoff?.status;
  useEffect(() => {
    if (!handoffState || handoffStatus !== 'pending') return undefined;
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/hr/line-handoff/status', {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: handoffState, secret: handoffSecret }),
        });
        const data = await response.json().catch(() => ({}));
        if (active && response.ok && data.status && data.status !== 'pending') {
          setHandoff(current => (current?.state === handoffState ? { ...current, status: data.status, via: data.via || null, error: '' } : current));
        }
      } catch { /* 網路暫時斷線：下一輪再查 */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    const timer = window.setInterval(check, 2000);
    document.addEventListener('visibilitychange', onVisible);
    check();
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [handoffState, handoffSecret, handoffStatus]);

  useEffect(() => {
    if (handoffStatus === 'expired') clearSavedHandoff();
  }, [handoffStatus]);

  async function startLineHandoff() {
    setHandoffBusy(true);
    setHandoffCode('');
    try {
      const response = await fetch('/api/hr/line-handoff/start', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.url || !data.state || !data.secret) throw new Error('unavailable');
      saveHandoff({ state: data.state, secret: data.secret });
      setHandoff({ state: data.state, secret: data.secret, status: 'pending', via: null, error: '' });
      // 主要方式：開啟 LINE 官方帳號聊天室（驗證碼已預填）；查不到官方帳號時直接走網頁驗證。
      setHandoffWebUrl(data.chatUrl ? data.url : '');
      window.location.assign(data.chatUrl || data.url);
    } catch {
      setHandoff({ state: '', secret: '', status: 'expired', error: 'unavailable' });
    } finally {
      setHandoffBusy(false);
    }
  }

  function cancelLineHandoff() {
    clearSavedHandoff();
    setHandoff(null);
    setHandoffCode('');
    setHandoffWebUrl('');
  }

  // 用交接單換成登入憑證。聊天室驗證（via=chat）不需要確認碼；網頁驗證（via=browser）要帶 6 位數確認碼。
  async function finishHandoff(code) {
    if (!handoff) return;
    setHandoffBusy(true);
    try {
      const result = await signIn('line-handoff', {
        state: handoff.state, secret: handoff.secret, code: String(code || '').replace(/\s+/g, ''), redirect: false, callbackUrl: '/',
      });
      if (result?.ok && !result?.error) {
        clearSavedHandoff();
        router.replace('/');
        return;
      }
      if (handoff.via === 'chat') {
        setHandoff(current => (current ? { ...current, status: 'expired', error: '' } : current));
        return;
      }
      // 確認碼錯誤：還有次數就留在輸入畫面；次數用完交接單已作廢，status 會變 expired。
      const response = await fetch('/api/hr/line-handoff/status', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: handoff.state, secret: handoff.secret }),
      }).catch(() => null);
      const data = response?.ok ? await response.json().catch(() => ({})) : {};
      setHandoff(current => (current ? { ...current, status: data.status === 'expired' ? 'expired' : 'ready', error: data.status === 'expired' ? '' : 'wrongCode' } : current));
      setHandoffCode('');
    } catch {
      setHandoff(current => (current ? { ...current, error: 'unavailable' } : current));
    } finally {
      setHandoffBusy(false);
    }
  }

  function submitHandoffCode(event) {
    event.preventDefault();
    finishHandoff(handoffCode);
  }

  // LINE 聊天室驗證完成：自動登入，每張交接單只觸發一次。
  useEffect(() => {
    if (handoff?.status === 'ready' && handoff.via === 'chat' && autoFinishedFor.current !== handoff.state) {
      autoFinishedFor.current = handoff.state;
      finishHandoff('');
    }
  // finishHandoff 每次 render 都是新函式；這裡只在交接單狀態改變時觸發。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoff?.state, handoff?.status, handoff?.via]);

  useEffect(() => {
    let active = true;
    getProviders().then(value => { if (active) { setProviders(value || {}); setProviderError(!value); } })
      .catch(() => { if (active) setProviderError(true); })
      .finally(() => { if (active) setProviderLoading(false); });
    return () => { active = false; };
  }, []);

  // LINE 預設用自動登入（跳到 LINE App 認證）。自動登入失敗時，改用「關閉自動登入」重試，
  // 這是 LINE 官方建議的處理方式。
  const retryLineWithoutAutoLogin = () => signIn('line', { callbackUrl: '/' }, { disable_auto_login: 'true' });

  // 一般 LINE 登入。電腦沒有手機版 LINE App 可以自動認證，所以關閉自動登入，
  // 直接在這個視窗顯示 LINE 網頁登入（掃 QR Code 或輸入 LINE 帳號密碼）。
  const startLineWebLogin = () => {
    if (desktop) { try { window.localStorage.setItem(WEB_LOGIN_KEY, String(Date.now())); } catch { /* 無法儲存時只是少了跨視窗接續 */ } }
    return signIn('line', { callbackUrl: '/' }, desktop ? { disable_auto_login: 'true' } : undefined);
  };

  async function submit(event) {
    event.preventDefault();
    setLoginError(false);
    setBusy(true);
    try {
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
        callbackUrl: '/',
      });
      // next-auth v5 的 signIn 在帳密錯誤時仍回 ok: true，只在 error 帶 CredentialsSignin；只看 ok 會直接導回首頁又被踢回登入頁，畫面沒有任何錯誤。
      if (result?.ok && !result?.error) router.replace('/');
      else setLoginError(true);
    } catch {
      setLoginError(true);
    } finally {
      setBusy(false);
    }
  }

  // 忘記密碼：不論帳號存在與否，API 都回同一份成功訊息，畫面也只顯示同一句話（防帳號枚舉）。
  async function submitForgot(event) {
    event.preventDefault();
    setForgotBusy(true);
    setForgotError(false);
    try {
      const response = await fetch('/api/hr/password-reset/request', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail, lang }),
      });
      if (!response.ok) throw new Error('unavailable');
      setForgotSent(true);
    } catch {
      setForgotError(true);
    } finally {
      setForgotBusy(false);
    }
  }

  const googleIcon = <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>;

  return (
    <main className={styles.page} translate="no"><HrLanguageTools />
      <aside className={styles.brandPanel} aria-hidden="true">
        <div className={styles.logo}><span className={styles.logoMark}>K</span><div className={styles.logoText}><strong>{text.brandName}</strong><span>KOLECION HR</span></div></div>
        <div className={styles.hero}>
          <h2>{text.heroTitleA}<br />{text.heroTitleB}</h2>
          <p>{text.heroBody}</p>
          <ul className={styles.features}>
            <li><ClipboardCheck size={20} />{text.featureProgress}</li>
            <li><FileText size={20} />{text.featureDocuments}</li>
            <li><MessagesSquare size={20} />{text.featureNotify}</li>
          </ul>
        </div>
        <div className={styles.foot}>{text.brandFoot}</div>
      </aside>
      <div className={styles.formSide}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>KOLECION HR</p>
        <h1>{forgotMode ? text.forgotTitle : registerMode ? text.registerTitle : text.title}</h1>
        <p className={styles.lead}>{forgotMode ? text.forgotLead : registerMode ? text.registerLead : text.lead}</p>
        {!registerMode && !forgotMode && <p className={styles.registerHint}>{text.firstTime}<a href="/hr/login?register=1">{text.registerLink}</a></p>}
        {registerMode&&<ol className={styles.steps}>{text.registerSteps.map((step,index)=><li key={step}><strong>{index+1}</strong><span>{step}</span></li>)}</ol>}

        {!forgotMode && authError && providers.line && (
          <div role="alert" className={styles.alert}>
            {text.lineRetryAlert}
            <button type="button" onClick={retryLineWithoutAutoLogin} className={`${styles.btn} ${styles.line}`}>
              {text.lineRetryButton}
            </button>
          </div>
        )}
        {!forgotMode && providers.line && handoff && <div className={styles.handoff} role="status" aria-live="polite">
          {handoff.status === 'pending' && <>
            <h2>{handoffText.waitingTitle}</h2>
            <p>{handoffText.waitingBody}</p>
            <p className={styles.handoffHint}>{handoffText.sheetHint}</p>
            {handoffWebUrl && <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={() => window.location.assign(handoffWebUrl)}>{handoffText.webFallback}</button>}
            <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={cancelLineHandoff}>{handoffText.cancel}</button>
          </>}
          {handoff.status === 'ready' && handoff.via === 'chat' && <p>{handoffText.signingIn}</p>}
          {handoff.status === 'ready' && handoff.via !== 'chat' && <form onSubmit={submitHandoffCode} className={styles.form}>
            <div><h2>{handoffText.codeTitle}</h2><p>{handoffText.codeBody}</p></div>
            <label className={styles.field}>{handoffText.codeLabel}
              <input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" maxLength={6} required autoFocus value={handoffCode} onChange={event => setHandoffCode(event.target.value.replace(/\D/g, ''))} />
            </label>
            {handoff.error === 'wrongCode' && <p role="alert" className={styles.handoffError}>{handoffText.wrongCode}</p>}
            {handoff.error === 'unavailable' && <p role="alert" className={styles.handoffError}>{handoffText.unavailable}</p>}
            <button type="submit" disabled={handoffBusy || handoffCode.length !== 6} className={`${styles.btn} ${styles.submit}`}>{handoffBusy ? handoffText.confirming : handoffText.confirm}</button>
            <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={cancelLineHandoff}>{handoffText.cancel}</button>
          </form>}
          {handoff.status === 'expired' && <>
            <p role="alert" className={styles.handoffError}>{handoff.error === 'unavailable' ? handoffText.unavailable : handoffText.expired}</p>
            <button type="button" disabled={handoffBusy} className={`${styles.btn} ${styles.line}`} onClick={startLineHandoff}><MessageCircle size={20} aria-hidden="true" />{handoffText.restart}</button>
            <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={cancelLineHandoff}>{handoffText.cancel}</button>
          </>}
        </div>}
        {!forgotMode && providers.line && !handoff && <button type="button" disabled={handoffBusy} className={`${styles.btn} ${styles.line}`} onClick={() => (standalone ? startLineHandoff() : startLineWebLogin())}>
          <MessageCircle size={20} aria-hidden="true" />{registerMode ? text.lineRegister : text.lineLogin}
        </button>}
        {!forgotMode && providers.google && <button type="button" className={`${styles.btn} ${styles.google}`} onClick={() => signIn('google', { callbackUrl: '/' })}>{googleIcon}{registerMode ? text.googleRegister : text.googleLogin}</button>}

        {!forgotMode && providerLoading && <p role="status">{text.providersLoading}</p>}
        {!forgotMode && providerError && <p role="alert">{text.providersError}</p>}
        {!forgotMode && !providerLoading && !providers.line && !providers.google && <p>{text.providersNone}</p>}
        {registerMode && !providerLoading && !providers.line && !providers.google && <Link href="/hr/login">{text.backToMemberLogin}</Link>}
        {!registerMode && !forgotMode && <><div className={styles.divider}>{text.divider}</div>
        <form onSubmit={submit} className={styles.form}>
          <label className={styles.field}>{text.emailLabel}
            <input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} aria-invalid={loginError} />
          </label>
          <label className={styles.field}>{text.passwordLabel}
            <input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} aria-invalid={loginError} aria-describedby={loginError ? 'login-error' : undefined} />
          </label>
          {loginError && <p id="login-error" role="alert" className={styles.inlineError}>{text.loginFailed}</p>}
          <button type="submit" disabled={busy} className={`${styles.btn} ${styles.submit}`}>{busy ? text.signingIn : text.signIn}</button>
          <button type="button" className={styles.textLink} onClick={() => { setForgotMode(true); setForgotEmail(email); setForgotSent(false); setForgotError(false); }}>{text.forgotPassword}</button>
        </form></>}
        {forgotMode && (forgotSent ? <>
          <p role="status" className={styles.notice}>{text.forgotSent}</p>
          <button type="button" className={`${styles.btn} ${styles.submit}`} onClick={() => setForgotMode(false)}>{text.backToLogin}</button>
        </> : <form onSubmit={submitForgot} className={styles.form}>
          <label className={styles.field}>{text.emailLabel}
            <input type="email" autoComplete="username" required value={forgotEmail} onChange={event => setForgotEmail(event.target.value)} />
          </label>
          {forgotError && <p role="alert" className={styles.inlineError}>{text.forgotFailed}</p>}
          <button type="submit" disabled={forgotBusy} className={`${styles.btn} ${styles.submit}`}>{forgotBusy ? text.forgotSending : text.forgotSubmit}</button>
          <button type="button" className={styles.textLink} onClick={() => setForgotMode(false)}>{text.backToLogin}</button>
        </form>)}
      </section>
      <p className={styles.legal}><a href="/privacy">{text.privacy}</a></p>
      </div>
    </main>
  );
}

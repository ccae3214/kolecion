"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { NOTIFY_COPY, detectNotifyEnvironment, normalizeVapidPublicKey, urlBase64ToUint8Array } from '@/lib/hr-call-notify-client-core';
import { copyFor, isSupportedLanguage } from '@/lib/language';
import styles from './HrCallNotify.module.css';

// 只切換這台裝置的網頁推播，不改 LINE 備援。
// 伺服器端沒有設定推播金鑰時整個按鈕不顯示；沒開網頁通知但綁定 LINE 的人，離線來電會改收 LINE 通知（伺服器端處理）。
const SW_URL = '/hr-push-sw.js';
const SW_SCOPE = '/hr-push/'; // 推播不需要控制頁面，放在沒有頁面的範圍，不影響網站既有的 Service Worker

async function callApi(method, body) {
  const response = await fetch('/api/hr/push', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let data = {};
  try { data = await response.json(); } catch { /* 沒有內容 */ }
  return { ok: response.ok, status: response.status, data };
}

// 註冊並等到 Service Worker 啟用（訂閱推播需要已啟用的 worker）。
async function registerWorker() {
  const registration = await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
  if (registration.active) return registration;
  const worker = registration.installing || registration.waiting;
  if (!worker) throw new Error('service worker unavailable');
  await new Promise((resolve, reject) => {
    const check = () => { if (worker.state === 'activated') resolve(); else if (worker.state === 'redundant') reject(new Error('service worker redundant')); };
    worker.addEventListener('statechange', check);
    check();
  });
  return registration;
}

// 等太久就放棄（例如 Firefox 的權限詢問被收在網址列、Safari 的 Service Worker 卡住），不要讓開關一直停在「處理中」。
async function withTimeout(promise, ms, code) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(code), { name: code })), ms);
    })]);
  } finally { clearTimeout(timer); }
}

// 舊版 Safari 的 requestPermission 只支援 callback、不回傳 Promise，兩種都要能用。
function askPermission() {
  return new Promise(resolve => {
    const result = Notification.requestPermission(resolve);
    if (result && typeof result.then === 'function') result.then(resolve, () => resolve(Notification.permission));
  });
}

const sameKey = (buffer, bytes) => {
  if (!buffer) return false;
  const a = new Uint8Array(buffer);
  return a.length === bytes.length && a.every((value, index) => value === bytes[index]);
};

// 記住「這台裝置的使用者開過通知」：瀏覽器自己丟掉訂閱（過期、清資料後權限還在）時，頁面會自動補訂閱，不用再手動重開。
// 使用者自己按關閉就會清掉；沒有權限時不會自動跳權限詢問（只有權限已允許才會補）。
// 同一頁可能同時有好幾個「通知」開關（聊天室標題、對話框、鈴鐺、提示卡）：其中一個開啟／關閉後，其他的要重新確認，不然會顯示舊狀態。
const CHANGED_EVENT = 'hr-push-changed';
const WANT_KEY = 'hr-push-wanted';
const RESYNC_MS = 6 * 60 * 60 * 1000; // 網頁一直開著（尤其是已安裝的 App）時，每 6 小時回到前景就再確認一次訂閱
const wantsPush = () => { try { return window.localStorage.getItem(WANT_KEY) === '1'; } catch { return false; } };
const rememberPush = on => { try { if (on) window.localStorage.setItem(WANT_KEY, '1'); else window.localStorage.removeItem(WANT_KEY); } catch { /* 無痕或封鎖儲存空間：只是不會自動補訂閱 */ } };

// 確認這台裝置的訂閱還有效並登記到伺服器；訂閱不見或金鑰換過時，若使用者開過通知就自動重新訂閱。回傳通知現在是否開著。
async function syncSubscription(config, language) {
  const key = normalizeVapidPublicKey(config.publicKey);
  if (!key) return false;
  const bytes = urlBase64ToUint8Array(key);
  const registration = await withTimeout(registerWorker(), 20000, 'ServiceWorkerTimeout');
  let subscription = await withTimeout(registration.pushManager.getSubscription(), 15000, 'SubscriptionTimeout');
  if (subscription && !sameKey(subscription.options?.applicationServerKey, bytes)) {
    if (!wantsPush()) return false;
    await subscription.unsubscribe();
    subscription = null;
  }
  const created = !subscription;
  if (created) {
    if (!wantsPush()) return false;
    subscription = await withTimeout(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }), 20000, 'SubscriptionTimeout');
  }
  const result = await withTimeout(callApi('POST', { type: 'subscribe', subscription: subscription.toJSON(), lang: language }), 15000, 'SubscriptionTimeout');
  if (!result.ok) { if (created) await subscription.unsubscribe().catch(() => {}); return false; }
  rememberPush(true);
  return true;
}

export default function HrCallNotify({ children, onStatus, compact = false }) {
  const { lang } = useLanguage();
  const language = isSupportedLanguage(lang) ? lang : 'zh';
  const t = copyFor(NOTIFY_COPY, language);
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [environment, setEnvironment] = useState(null);
  const [subscriptionState, setSubscriptionState] = useState(null);
  const [showHelp, setShowHelp] = useState(false);
  const [busy, setBusy] = useState(null);
  const action = useRef(false);
  const lastSync = useRef(0);
  const self = useRef({});
  const [message, setMessage] = useState(null);

  const detect = useCallback(() => {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const current = detectNotifyEnvironment({
      userAgent: window.navigator.userAgent,
      maxTouchPoints: window.navigator.maxTouchPoints,
      standalone,
      isSecureContext: window.isSecureContext,
      hasServiceWorker: 'serviceWorker' in navigator,
      hasPushManager: 'PushManager' in window,
      hasNotification: 'Notification' in window,
      permission: 'Notification' in window ? Notification.permission : 'default',
    });
    setEnvironment(current);
    return current;
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { detect(); }, [detect]);

  // 讀取伺服器的推播設定。失敗時不再默默把開關停用（以前會變成「關閉」而且點不動），
  // 而是記下原因，按開關時重新讀取一次，還是失敗就顯示錯誤。
  const loadConfig = useCallback(async () => {
    try {
      const result = await withTimeout(callApi('GET'), 15000, 'ConfigTimeout');
      if (result.ok) { setConfig(result.data); setConfigError(null); return { data: result.data, error: null }; }
      setConfigError(result.data || {});
      return { data: null, error: result.data || {} };
    } catch { setConfigError({}); return { data: null, error: {} }; }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { loadConfig(); }, [loadConfig]);

  // 確認本機訂閱與公鑰都仍有效，並在伺服器接受後才亮燈。
  const confirmed = subscriptionState?.config === config && subscriptionState?.language === language;
  const subscribed = environment === 'available' && confirmed && subscriptionState.on;
  const canCheck = environment === 'available' && config?.enabled && Notification.permission === 'granted';
  const checking = (!config && !configError) || (canCheck && !confirmed && !busy);
  useEffect(() => {
    if (!canCheck || action.current || confirmed) return undefined;
    let active = true;
    (async () => {
      let on = false;
      try { on = await syncSubscription(config, language); } catch { /* 沒辦法確認時維持關閉狀態，使用者可以手動重新開啟 */ }
      lastSync.current = Date.now();
      if (active) setSubscriptionState({ config, language, on });
    })();
    return () => { active = false; };
  }, [config, language, canCheck, confirmed, busy]);

  // 網頁（或已安裝的 App）一直開著時，回到前景就再確認一次，訂閱被瀏覽器換掉或丟掉也能自動補上。
  useEffect(() => {
    if (!canCheck || !confirmed) return undefined;
    const onVisible = async () => {
      if (document.visibilityState !== 'visible' || action.current || Date.now() - lastSync.current < RESYNC_MS) return;
      lastSync.current = Date.now();
      try {
        const on = await syncSubscription(config, language);
        if (on !== subscribed) setSubscriptionState({ config, language, on });
      } catch { /* 暫時連不上就維持現狀，下次回到前景再試 */ }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [config, language, canCheck, confirmed, subscribed]);

  // 別的開關改了這台裝置的通知：清掉目前的確認結果，下面的檢查會重新讀取實際狀態。自己發出的事件不用處理。
  useEffect(() => {
    const onChanged = event => { if (event.detail?.source !== self.current) setSubscriptionState(null); };
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CHANGED_EVENT, onChanged);
  }, []);

  // 精簡版的訊息浮在對話上方，幾秒後自動收起，不要一直蓋住聊天內容。
  useEffect(() => {
    if (!compact || !message) return undefined;
    const timer = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [compact, message]);

  const visible = environment && (!config || config.enabled);

  // 錯誤訊息後面附上瀏覽器的錯誤代碼（例如 NotAllowedError），回報問題時比較好查。
  const fail = (text, data, error) => {
    const detail = error?.name && error.name !== 'Error' ? ` (${error.name})` : '';
    setMessage({ error: true, text: `${(language === 'zh' ? data?.error : data?.en) || text}${detail}` });
  };

  const enable = async () => {
    let current = config;
    let on = false;
    try {
      // 一定要先要權限：Safari／Firefox 只接受「使用者按下去當下」發出的權限詢問，前面不能先等網路。
      const permission = await withTimeout(askPermission(), 60000, 'PermissionTimeout');
      detect();
      if (permission !== 'granted') { fail(t.errors.permission); return; }
      const loaded = config?.publicKey ? { data: config, error: null } : await loadConfig();
      current = loaded.data;
      const publicKey = normalizeVapidPublicKey(current?.publicKey);
      if (!current?.enabled || !publicKey) { fail(current?.enabled ? t.errors.badKey : t.errors.config, loaded.error || configError); return; }
      const key = urlBase64ToUint8Array(publicKey);
      const registration = await withTimeout(registerWorker(), 20000, 'ServiceWorkerTimeout');
      let subscription = await registration.pushManager.getSubscription();
      // 推播金鑰換過時，舊訂閱不能再用，要重新訂閱
      if (subscription && !sameKey(subscription.options?.applicationServerKey, key)) { await subscription.unsubscribe(); subscription = null; }
      const created = !subscription;
      if (created) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const result = await callApi('POST', { type: 'subscribe', subscription: subscription.toJSON(), lang: language });
      if (!result.ok) { if (created) await subscription.unsubscribe().catch(() => {}); fail(t.errors.server, result.data); return; }
      on = true;
      rememberPush(true);
    } catch (error) {
      if (error?.name === 'PermissionTimeout') fail(t.errors.permissionTimeout, null, error);
      else fail(t.errors.subscribe, null, error);
    } finally { setSubscriptionState({ config: current, language, on }); }
  };

  const disable = async () => {
    try {
      const registration = await withTimeout(registerWorker(), 20000, 'ServiceWorkerTimeout');
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const result = await callApi('POST', { type: 'unsubscribe', endpoint: subscription.endpoint });
        if (!result.ok) { fail(t.errors.disable, result.data); return; }
        const removed = await subscription.unsubscribe();
        if (!removed && await registration.pushManager.getSubscription()) { fail(t.errors.disable); return; }
      }
      rememberPush(false);
      setSubscriptionState({ config, language, on: false });
    } catch (error) { fail(t.errors.disable, null, error); }
  };

  const sendTest = async () => {
    try {
      const result = await callApi('POST', { type: 'test', lang: language });
      if (result.ok) setMessage({ error: false, text: t.testSent }); else fail(t.errors.test, result.data);
    } catch { fail(t.errors.test); }
  };

  const run = async (kind, handler) => {
    if (action.current) return;
    action.current = true;
    setBusy(kind);
    setMessage(null);
    try { await handler(); }
    finally {
      action.current = false; setBusy(null);
      if (kind === 'enable' || kind === 'disable') window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { source: self.current } }));
    }
  };

  const guide = environment === 'ios-install' ? t.iosInstall : environment === 'denied' ? t.denied : null;
  const plain = { insecure: t.insecure, inapp: t.inapp, unsupported: t.unsupported }[environment];

  const available = environment === 'available';
  // 讓外面的提示卡知道目前狀態（有沒有開、環境能不能開）；不影響這個元件自己的運作。
  useEffect(() => { onStatus?.({ environment, visible: !!visible, subscribed, checking }); }, [onStatus, environment, visible, subscribed, checking]);
  const touchToggle = () => {
    const current = detect();
    if (current !== 'available') { setShowHelp(value => !value); return; }
    setShowHelp(false);
    void (subscribed ? run('disable', disable) : run('enable', enable));
  };

  return <>
    {visible && <button type="button" className={`${styles.switch}${compact ? ` ${styles.switchCompact}` : ''}`} role={available ? 'switch' : undefined}
      aria-label={compact ? t.button : undefined} aria-checked={available ? subscribed : undefined} aria-expanded={!available ? showHelp : undefined}
      aria-controls={!available && showHelp ? 'hr-call-notify-help' : undefined} aria-busy={checking || !!busy}
      disabled={checking || !!busy} onClick={touchToggle}
      title={`${t.button}：${checking || busy ? t.working : subscribed ? t.stateOn : t.stateOff}`}>
      {compact ? <><Bell size={16} aria-hidden="true" /><span className={styles.compactLabel}>{t.button}</span></> : t.button}<span className={styles.dot} aria-hidden="true" />
    </button>}
    {children}
    {visible && ((!compact && subscribed) || message || busy === 'enable' || (!available && showHelp)) && <div className={`${styles.feedback}${compact ? ` ${styles.feedbackCompact}` : ''}`}>
      {busy === 'enable' && <p role="status">{t.working} {t.permissionHint}</p>}
      {message && <p className={`${styles.message} ${message.error ? styles.isError : ''}`} role="status">{message.text}</p>}
      {!available && showHelp && <div id="hr-call-notify-help">
        {guide && <><strong>{guide.title}</strong><ol className={styles.steps}>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>{guide.note && <p>{guide.note}</p>}</>}
        {plain && <p>{plain}</p>}
        <p>{t.lineNote}</p>
      </div>}
      {!compact && subscribed && <details className={styles.keep}>
        <summary>{t.keep.title}</summary>
        <ul className={styles.steps}>{t.keep.steps.map(step => <li key={step}>{step}</li>)}</ul>
      </details>}
      {!compact && subscribed && <button type="button" className={styles.test} disabled={!!busy} onClick={() => void run('test', sendTest)}>{busy === 'test' ? t.working : t.test}</button>}
    </div>}
  </>;
}

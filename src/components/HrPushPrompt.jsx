"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import HrCallNotify from '@/components/HrCallNotify';
import styles from './HrPushPrompt.module.css';

// 登入後的「開啟手機推播」提示卡。瀏覽器規定一定要使用者按下「允許」才能開，網站不能偷偷開，
// 所以這裡做到最接近預設開啟的方式：
//  - 這台裝置已經允許過：HrCallNotify 一掛載就自動補上訂閱，卡片不會出現。
//  - 還沒開過：頂端出現提示卡，按一下開關就跳出瀏覽器的允許視窗；按「之後再說」這台裝置不再提示。
// 瀏覽器不支援（或不是安全連線）時不顯示卡片，不打擾使用者。
const DISMISS_KEY = 'hr-push-prompt-dismissed';
const COPY = {
  zh: { title: '開啟手機推播', body: '開啟後，面試通知、來電與訊息會直接跳出在這台裝置上，不會漏掉。', later: '之後再說' },
  en: { title: 'Turn on phone push', body: 'Interview notices, calls and messages will pop up on this device so you never miss them.', later: 'Maybe later' },
  tl: { title: 'I-on ang push sa telepono', body: 'Lalabas agad sa device na ito ang mga abiso sa interview, tawag at mensahe para hindi ka mahuli.', later: 'Mamaya na lang' },
};
const NO_PROMPT_ENVIRONMENTS = ['unsupported', 'insecure'];

function readDismissed() {
  try { return window.localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
}

export default function HrPushPrompt() {
  const { lang } = useLanguage();
  const t = COPY[lang] || COPY.zh;
  const [status, setStatus] = useState(null);
  const [dismissed, setDismissed] = useState(true); // 讀到本機紀錄前先不顯示，避免閃一下
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 讀取瀏覽器本機儲存，只能在掛載後做
  useEffect(() => { setDismissed(readDismissed()); }, []);
  const onStatus = useCallback(next => setStatus(next), []);
  const show = !dismissed && !!status?.visible && !status.checking && !status.subscribed && !NO_PROMPT_ENVIRONMENTS.includes(status.environment);
  const dismiss = () => { setDismissed(true); try { window.localStorage.setItem(DISMISS_KEY, '1'); } catch { /* 無痕模式存不了就只在這次瀏覽有效 */ } };
  // HrCallNotify 一直掛著（才能自動補訂閱）；卡片沒要顯示時只是把外框藏起來。
  return <div className={styles.card} hidden={!show} role="region" aria-label={t.title}>
    <div className={styles.text}><strong>🔔 {t.title}</strong><span>{t.body}</span></div>
    <div className={styles.actions}>
      <HrCallNotify onStatus={onStatus} />
      <button type="button" className={styles.later} onClick={dismiss}>{t.later}</button>
    </div>
  </div>;
}

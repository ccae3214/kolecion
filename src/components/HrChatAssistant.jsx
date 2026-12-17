"use client";

import { useEffect, useRef, useState } from 'react';
import { Bot, Send, X } from 'lucide-react';
import styles from './HrChatAssistant.module.css';
import { useLanguage } from '@/context/LanguageContext';
import { readJson } from '@/lib/hr-read-json';

// 聊天室小幫手：把 LINE bot 的查詢功能（案件進度、文件、待辦、體檢／訓練、我的身分）放進網站。
// 回答由 /api/hr/assistant 產生，權限範圍與 LINE 相同（只看得到自己帳號可見的資料）。
const COPY = {
  zh: { title: 'Kolecion 小幫手', close: '關閉小幫手', placeholder: '輸入「案件」、「文件」、「待辦」…', send: '送出', thinking: '查詢中…', error: '小幫手暫時無法使用，請稍後再試。', hello: '你好！點下面的按鈕，或直接輸入問題，我會幫你查詢目前的進度。',
    chips: { cases: '案件進度', documents: '文件', tasks: '待辦', training: '體檢／訓練', identity: '我的身分', help: '說明' } },
  en: { title: 'Kolecion assistant', close: 'Close assistant', placeholder: 'Type “cases”, “documents”, “tasks”…', send: 'Send', thinking: 'Checking…', error: 'The assistant is unavailable right now. Please try again later.', hello: 'Hi! Tap a button below or type a question, and I will check your current progress.',
    chips: { cases: 'Case progress', documents: 'Documents', tasks: 'Tasks', training: 'Medical / training', identity: 'My identity', help: 'Help' } },
  tl: { title: 'Kolecion assistant', close: 'Isara ang assistant', placeholder: 'I-type ang “cases”, “documents”, “tasks”…', send: 'Ipadala', thinking: 'Sinusuri…', error: 'Hindi available ang assistant ngayon. Subukan ulit mamaya.', hello: 'Kumusta! Pindutin ang button sa ibaba o mag-type ng tanong, at titingnan ko ang kasalukuyang progreso.',
    chips: { cases: 'Progreso ng kaso', documents: 'Mga dokumento', tasks: 'Mga gawain', training: 'Medical / training', identity: 'Aking pagkakakilanlan', help: 'Tulong' } },
};

export default function HrChatAssistant({ onClose }) {
  const { lang } = useLanguage();
  const text = COPY[lang] || COPY.zh;
  const [log, setLog] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef(null);
  useEffect(() => { bottomRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [log, busy]);

  async function ask(payload, label) {
    if (busy) return;
    setBusy(true);
    setLog(items => [...items, { from: 'me', body: label }]);
    try {
      const response = await fetch('/api/hr/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, lang }) });
      const body = await readJson(response);
      setLog(items => [...items, { from: 'bot', body: response.ok ? body.reply : (lang === 'zh' ? body.error : text.error) || text.error }]);
    } catch {
      setLog(items => [...items, { from: 'bot', body: text.error }]);
    } finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    setDraft('');
    void ask({ text: value }, value);
  }
  return <section className={styles.panel} aria-label={text.title}>
    <header><strong><Bot size={16} aria-hidden="true" /> {text.title}</strong><button type="button" onClick={onClose} aria-label={text.close} title={text.close}><X size={16} aria-hidden="true" /></button></header>
    <div className={styles.chips}>{Object.entries(text.chips).map(([command, label]) => <button type="button" key={command} disabled={busy} onClick={() => void ask({ command }, label)}>{label}</button>)}</div>
    <div className={styles.log} aria-live="polite">
      <p className={styles.bot}>{text.hello}</p>
      {log.map((item, index) => <p key={index} className={item.from === 'me' ? styles.me : styles.bot}>{item.body}</p>)}
      {busy && <p className={styles.bot}>{text.thinking}</p>}
      <div ref={bottomRef} />
    </div>
    <form onSubmit={submit}><input value={draft} onChange={event => setDraft(event.target.value)} maxLength={100} placeholder={text.placeholder} aria-label={text.placeholder} /><button type="submit" disabled={busy || !draft.trim()} aria-label={text.send}><Send size={15} aria-hidden="true" /></button></form>
  </section>;
}

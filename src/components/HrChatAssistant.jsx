"use client";

import { useEffect, useRef, useState } from 'react';
import { Bot, ChevronLeft, Send } from 'lucide-react';
import styles from './HrChat.module.css';
import assistantStyles from './HrChatAssistant.module.css';
import { useLanguage } from '@/context/LanguageContext';
import { readJson } from '@/lib/hr-read-json';
import { isCoarsePointer, shouldSendChatOnEnter } from '@/lib/hr-chat-ui';

// 聊天室裡的「Kolecion 小幫手」：像跟一個人聊天，把 LINE bot 的查詢功能
// （案件進度、文件、待辦、體檢／訓練、我的身分）放進網站。回答由 /api/hr/assistant 產生，
// 權限範圍與 LINE 相同（只看得到自己帳號可見的資料）。對話紀錄由 HrChat 保管，切換聊天室不會消失。
export const ASSISTANT_COPY = {
  zh: { name: 'Kolecion 小幫手', subtitle: '查詢案件進度、文件、待辦', back: '返回聊天室清單', placeholder: '輸入「案件」、「文件」、「待辦」…', send: '送出', sending: '查詢中…', error: '小幫手暫時無法使用，請稍後再試。', hello: '你好！點下面的按鈕，或直接輸入問題，我會幫你查詢目前的進度。', me: '我', bot: 'Kolecion 小幫手', preview: '點我查詢案件進度',
    chips: { cases: '案件進度', documents: '文件', tasks: '待辦', training: '體檢／訓練', identity: '我的身分', help: '說明' } },
  en: { name: 'Kolecion assistant', subtitle: 'Check case progress, documents and tasks', back: 'Back to chat list', placeholder: 'Type “cases”, “documents”, “tasks”…', send: 'Send', sending: 'Checking…', error: 'The assistant is unavailable right now. Please try again later.', hello: 'Hi! Tap a button below or type a question, and I will check your current progress.', me: 'Me', bot: 'Kolecion assistant', preview: 'Tap to check case progress',
    chips: { cases: 'Case progress', documents: 'Documents', tasks: 'Tasks', training: 'Medical / training', identity: 'My identity', help: 'Help' } },
  tl: { name: 'Kolecion assistant', subtitle: 'Tingnan ang progreso, dokumento at gawain', back: 'Bumalik sa listahan ng chat', placeholder: 'I-type ang “cases”, “documents”, “tasks”…', send: 'Ipadala', sending: 'Sinusuri…', error: 'Hindi available ang assistant ngayon. Subukan ulit mamaya.', hello: 'Kumusta! Pindutin ang button sa ibaba o mag-type ng tanong, at titingnan ko ang kasalukuyang progreso.', me: 'Ako', bot: 'Kolecion assistant', preview: 'Pindutin para tingnan ang progreso',
    chips: { cases: 'Progreso ng kaso', documents: 'Mga dokumento', tasks: 'Mga gawain', training: 'Medical / training', identity: 'Aking pagkakakilanlan', help: 'Tulong' } },
};

export function useAssistantCopy() {
  const { lang } = useLanguage();
  return ASSISTANT_COPY[lang] || ASSISTANT_COPY.zh;
}

// 對話框內容（標題列、訊息、輸入框）。放在 HrChat 的 .conversation 裡面，版面與一般聊天室相同。
export default function HrChatAssistant({ log, setLog, onBack }) {
  const { lang } = useLanguage();
  const text = ASSISTANT_COPY[lang] || ASSISTANT_COPY.zh;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  useEffect(() => { const panel = listRef.current; if (panel) panel.scrollTop = panel.scrollHeight; }, [log, busy]);

  async function ask(payload, label) {
    if (busy) return;
    setBusy(true);
    setLog(items => [...items, { from: 'me', body: label, at: Date.now() }]);
    try {
      const response = await fetch('/api/hr/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, lang }) });
      const body = await readJson(response);
      setLog(items => [...items, { from: 'bot', body: response.ok && body.reply ? body.reply : text.error, at: Date.now() }]);
    } catch {
      setLog(items => [...items, { from: 'bot', body: text.error, at: Date.now() }]);
    } finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    const value = draft.trim();
    if (!value || busy) return;
    setDraft('');
    void ask({ text: value }, value);
  }
  const time = at => new Date(at).toLocaleTimeString(lang === 'zh' ? 'zh-TW' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  return <>
    <div className={styles.conversationHeader}>
      <button type="button" className={styles.backButton} onClick={onBack} aria-label={text.back}><ChevronLeft size={22} /></button>
      <div className={styles.headerText}><strong>{text.name}</strong><small>{text.subtitle}</small></div>
    </div>
    <div className={styles.messageList} aria-live="polite" ref={listRef}>
      <article className={styles.message}><div className={styles.messageMeta}><strong>{text.bot}</strong></div><p>{text.hello}</p></article>
      {log.map((item, index) => <article className={`${styles.message} ${item.from === 'me' ? assistantStyles.mine : ''}`} key={index}><div className={styles.messageMeta}><strong>{item.from === 'me' ? text.me : text.bot}</strong><span>{time(item.at)}</span></div><p>{item.body}</p></article>)}
      {busy && <article className={styles.message}><p>{text.sending}</p></article>}
      <div className={assistantStyles.chips}>{Object.entries(text.chips).map(([command, label]) => <button type="button" key={command} disabled={busy} onClick={() => void ask({ command }, label)}>{label}</button>)}</div>
    </div>
    <form className={styles.composer} onSubmit={submit}>
      <textarea aria-label={text.placeholder} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (shouldSendChatOnEnter(event, { coarsePointer: isCoarsePointer() })) submit(event); }} maxLength={100} rows={2} placeholder={text.placeholder} />
      <button type="submit" disabled={busy || !draft.trim()} aria-label={text.send}><Send size={16} /><span className={styles.sendLabel}>{busy ? text.sending : text.send}</span></button>
    </form>
  </>;
}

export function AssistantRoomButton({ active, onOpen, preview }) {
  const text = useAssistantCopy();
  return <button type="button" className={`${styles.room} ${active ? styles.roomActive : ''}`} onClick={onOpen} aria-current={active ? 'true' : undefined}><strong><Bot size={15} aria-hidden="true" /> {text.name}</strong><span>{text.subtitle}</span><small>{preview || text.preview}</small></button>;
}

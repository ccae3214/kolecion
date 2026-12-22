"use client";

// 我的資料自助綁定第二種登入方式（第四輪第 8 項）：補 email＋密碼，或用 LINE
// 交接確認碼綁定 LINE。換 SIM／換 LINE 帳號時，另一種方式還能登入，帳號不分裂。
import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';

const COPY = {
  zh: { title: '登入方式綁定', hint: '綁定第二種登入方式，換手機或 LINE 帳號時還能登入同一個帳號。',
    email: 'Email', password: '設定密碼（至少 10 字元）', bind: '綁定 Email／密碼', binding: '綁定中…',
    boundEmail: email => `已綁定 Email：${email}`, boundLine: '已綁定 LINE',
    lineStart: '綁定 LINE', lineHint: '開啟 LINE 完成驗證後，回到這裡輸入確認碼（聊天室驗證不需確認碼）。',
    code: 'LINE 確認碼', lineBind: '完成 LINE 綁定', done: '綁定完成。', failed: '綁定失敗，請稍後再試。' },
  en: { title: 'Sign-in methods', hint: 'Bind a second sign-in method so you can still sign in after changing your phone or LINE account.',
    email: 'Email', password: 'Set password (at least 10 characters)', bind: 'Bind email / password', binding: 'Binding…',
    boundEmail: email => `Email bound: ${email}`, boundLine: 'LINE bound',
    lineStart: 'Bind LINE', lineHint: 'Finish verification in LINE, then enter the confirmation code here (chat verification needs no code).',
    code: 'LINE confirmation code', lineBind: 'Finish LINE binding', done: 'Binding complete.', failed: 'Binding failed. Please try again.' },
  tl: { title: 'Mga paraan ng pag-sign in', hint: 'Mag-bind ng pangalawang paraan ng pag-sign in para makapag-sign in pa rin kahit magpalit ng telepono o LINE account.',
    email: 'Email', password: 'Magtakda ng password (hindi bababa sa 10 character)', bind: 'I-bind ang email / password', binding: 'Bina-bind…',
    boundEmail: email => `Naka-bind na email: ${email}`, boundLine: 'Naka-bind na ang LINE',
    lineStart: 'I-bind ang LINE', lineHint: 'Tapusin ang beripikasyon sa LINE, pagkatapos ilagay dito ang confirmation code (hindi kailangan ng code sa chat verification).',
    code: 'LINE confirmation code', lineBind: 'Tapusin ang pag-bind ng LINE', done: 'Tapos na ang pag-bind.', failed: 'Nabigo ang pag-bind. Subukan muli.' },
};

export default function HrAccountBinding({ actor = {}, onChanged }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [handoff, setHandoff] = useState(null);
  const [code, setCode] = useState('');
  const hasEmail = !!actor.hasEmail;
  const hasLine = !!actor.hasLine;
  if (hasEmail && hasLine) return null;

  async function patch(body) {
    const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || t.failed);
    return data;
  }

  async function bindEmailPassword(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      await patch({ type: 'member-self-bind', email: email.trim(), password });
      setMessage(t.done); setPassword('');
      if (onChanged) await onChanged();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }

  async function startLine() {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/hr/line-handoff/start', { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.state || !data.secret) throw new Error(t.failed);
      setHandoff({ state: data.state, secret: data.secret });
      window.open(data.chatUrl || data.url, '_blank', 'noopener');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }

  async function finishLine(event) {
    event.preventDefault();
    if (busy || !handoff) return;
    setBusy(true); setMessage('');
    try {
      await patch({ type: 'member-self-bind-line', state: handoff.state, secret: handoff.secret, code: code.trim() });
      setMessage(t.done); setHandoff(null); setCode('');
      if (onChanged) await onChanged();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }

  return <section className="hr-member-card hr-account-binding">
    <h2>{t.title}</h2>
    <p>{t.hint}</p>
    {hasEmail && <p>{t.boundEmail(actor.email || '')}</p>}
    {hasLine && <p>{t.boundLine}</p>}
    <form onSubmit={bindEmailPassword}>
      {!hasEmail && <label>{t.email}<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>}
      <label>{t.password}<input type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
      <button type="submit" disabled={busy}>{busy ? t.binding : t.bind}</button>
    </form>
    {!hasLine && <div>
      <button type="button" disabled={busy} onClick={() => void startLine()}>{t.lineStart}</button>
      {handoff && <form onSubmit={finishLine}>
        <p>{t.lineHint}</p>
        <label>{t.code}<input inputMode="numeric" value={code} onChange={event => setCode(event.target.value)} /></label>
        <button type="submit" disabled={busy}>{busy ? t.binding : t.lineBind}</button>
      </form>}
    </div>}
    {message && <p role="status">{message}</p>}
  </section>;
}

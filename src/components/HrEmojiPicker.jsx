"use client";

import { useEffect, useId, useRef, useState } from 'react';
import './hr-emoji.css';
import { EMOJI_GROUPS, RECENT_EMOJI_STORAGE_KEY, addRecent, insertAtCursor, parseRecent } from '@/lib/hr-emoji';

// 聊天輸入框旁的 emoji 面板：點按鈕開啟，點一個 emoji 就插在輸入框的游標位置，最近用過的會排在最前面。
// 中文、英文、Filipino 的文字在這裡（這個元件不在 HrChat／HrCallProvider 各自的翻譯範圍內）。
export const EMOJI_COPY = {
  zh: { open: '表情符號', close: '關閉表情符號', recent: '最近使用', groups: { faces: '表情', hands: '手勢', symbols: '愛心與符號', work: '工作與物品', nature: '食物與自然' } },
  en: { open: 'Emoji', close: 'Close emoji', recent: 'Recently used', groups: { faces: 'Faces', hands: 'Hands', symbols: 'Hearts & symbols', work: 'Work & objects', nature: 'Food & nature' } },
  tl: { open: 'Emoji', close: 'Isara ang emoji', recent: 'Kamakailang ginamit', groups: { faces: 'Mga mukha', hands: 'Mga kamay', symbols: 'Puso at simbolo', work: 'Trabaho at gamit', nature: 'Pagkain at kalikasan' } },
};

// 把 emoji 插進輸入框：用輸入框目前的游標位置，插入後游標移到 emoji 後面。電腦會把焦點還給輸入框；
// 手機不主動聚焦，免得每點一個 emoji 鍵盤就彈出來。超過字數上限就不插入。
export function pickInto(inputRef, value, setValue, emoji, max = 3000) {
  const element = inputRef.current;
  const start = element?.selectionStart;
  const end = element?.selectionEnd;
  const result = insertAtCursor(value, start, end, emoji, max);
  if (!result) return;
  setValue(result.value);
  window.requestAnimationFrame(() => {
    if (!element) return;
    try {
      if (window.matchMedia?.('(pointer: fine)').matches) element.focus({ preventScroll: true });
      element.setSelectionRange(result.caret, result.caret);
    } catch { /* 輸入框已經不在畫面上 */ }
  });
}

function readRecent() {
  try { return parseRecent(window.localStorage.getItem(RECENT_EMOJI_STORAGE_KEY)); } catch { return []; }
}
function writeRecent(list) {
  try { window.localStorage.setItem(RECENT_EMOJI_STORAGE_KEY, JSON.stringify(list)); } catch { /* 無痕模式或被封鎖時不記錄 */ }
}

export default function HrEmojiPicker({ lang = 'zh', onPick, disabled = false }) {
  const copy = EMOJI_COPY[lang] || EMOJI_COPY.en;
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState([]);
  const [tab, setTab] = useState('faces');
  const rootRef = useRef(null);
  const toggleRef = useRef(null);
  const popoverId = useId();

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { setRecent(readRecent()); }, []);

  // 點面板外面或按 Esc 就關閉（Esc 時焦點回到按鈕）
  useEffect(() => {
    if (!open) return undefined;
    // 通話視窗可以彈出成獨立視窗，所以用元件所在的 document，不是目前頁面的 document
    const doc = rootRef.current?.ownerDocument || document;
    const outside = event => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    const key = event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); toggleRef.current?.focus(); } };
    doc.addEventListener('pointerdown', outside);
    doc.addEventListener('keydown', key, true);
    return () => { doc.removeEventListener('pointerdown', outside); doc.removeEventListener('keydown', key, true); };
  }, [open]);

  const choose = emoji => {
    onPick(emoji);
    setRecent(current => { const next = addRecent(current, emoji); writeRecent(next); return next; });
  };
  const group = EMOJI_GROUPS.find(item => item.key === tab) || EMOJI_GROUPS[0];
  const tabs = recent.length ? [{ key: 'recent', icon: '🕘', emojis: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
  const current = tabs.find(item => item.key === tab) || group;
  const label = key => (key === 'recent' ? copy.recent : copy.groups[key]);

  return <div className="hr-emoji-root" ref={rootRef}>
    <button type="button" ref={toggleRef} className="hr-emoji-toggle" disabled={disabled} onClick={() => setOpen(value => !value)}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? popoverId : undefined} aria-label={open ? copy.close : copy.open} title={open ? copy.close : copy.open}>🙂</button>
    {open && <div className="hr-emoji-popover" id={popoverId} role="dialog" aria-label={copy.open}>
      <div className="hr-emoji-tabs" role="tablist">
        {tabs.map(item => <button type="button" key={item.key} role="tab" className="hr-emoji-tab" aria-selected={current.key === item.key} aria-label={label(item.key)} title={label(item.key)} onClick={() => setTab(item.key)}>{item.icon}</button>)}
      </div>
      <p className="hr-emoji-label">{label(current.key)}</p>
      <div className="hr-emoji-grid" role="group" aria-label={label(current.key)}>
        {current.emojis.map(emoji => <button type="button" key={emoji} className="hr-emoji-item" onClick={() => choose(emoji)} aria-label={emoji}>{emoji}</button>)}
      </div>
    </div>}
  </div>;
}

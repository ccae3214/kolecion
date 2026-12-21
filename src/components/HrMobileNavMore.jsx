"use client";

import { useState } from 'react';
import { Ellipsis } from 'lucide-react';

// 手機底部列只放前 5 項＋「更多」：點更多展開其餘項目（nav 加上 nav-expanded，樣式在 hr-*-mobile-nav.css）。
// 桌機版由 CSS 隱藏這個按鈕，導航維持全部顯示。activeIndex >= 5 時「更多」顯示選中狀態，讓使用者知道目前頁面收在裡面。
// 總數 <= 6 時不顯示「更多」：第 6 項直接排進底部列（nav 加 nav-show-all，CSS 不隱藏第 6 項），
// 為了一項（例如管理員導航的操作紀錄）多點一層沒必要；總數 <= 5 時更多裡面更是空的。
export default function HrMobileNavMore({ activeIndex = -1, total = Infinity }) {
  const [expanded, setExpanded] = useState(false);
  if (total <= 6) return null;
  return <button
    type="button"
    className={`hr-nav-more${activeIndex >= 5 && !expanded ? ' active' : ''}`}
    aria-expanded={expanded}
    onClick={event => {
      const nav = event.currentTarget.closest('nav');
      const next = !expanded;
      setExpanded(next);
      nav?.classList.toggle('nav-expanded', next);
    }}
  ><Ellipsis size={17} aria-hidden="true" />{expanded ? '收合' : '更多'}</button>;
}

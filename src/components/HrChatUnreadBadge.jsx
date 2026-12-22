"use client";

import { useEffect, useState } from 'react';

// 聊天分頁的未讀徽章：提醒卡不再重複列聊天室未讀，未讀數只顯示在聊天入口本身。
// 第三輪第 7 項單位統一：徽章算「有未讀的聊天室間數」，與待處理佇列的聊天列數同口徑
// （以前算未讀訊息則數，同畫面「聊天 12、待處理 3」對不起來）；每間的則數在聊天室列上標。
export default function HrChatUnreadBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      try {
        const response = await fetch('/api/hr/chat', { cache: 'no-store' });
        if (!response.ok) return;
        const chat = await response.json();
        if (!active) return;
        setCount((chat.rooms || []).filter(room => Number(room.unreadCount || 0) > 0).length);
      } catch { /* 下次重新整理時會再同步 */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (!count) return null;
  return <b aria-label={`未讀聊天室 ${count} 間`} title={`未讀聊天室 ${count} 間`} style={{ display: 'inline-grid', placeItems: 'center', minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: '#c0392b', color: '#fff', fontSize: 11, fontWeight: 800, lineHeight: 1 }}>{count > 99 ? '99+' : count}</b>;
}

"use client";

import { useEffect, useState } from 'react';

// 聊天分頁的未讀徽章：提醒卡不再重複列聊天室未讀，未讀數只顯示在聊天入口本身。
export default function HrChatUnreadBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/hr/chat', { cache: 'no-store' });
        if (!response.ok) return;
        const chat = await response.json();
        if (!active) return;
        setCount((chat.rooms || []).reduce((sum, room) => sum + Number(room.unreadCount || 0), 0));
      } catch { /* 下次重新整理時會再同步 */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (!count) return null;
  return <b aria-label={`未讀訊息 ${count}`} style={{ display: 'inline-grid', placeItems: 'center', minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: '#c0392b', color: '#fff', fontSize: 11, fontWeight: 800, lineHeight: 1 }}>{count > 99 ? '99+' : count}</b>;
}

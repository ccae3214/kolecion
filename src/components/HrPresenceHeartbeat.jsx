"use client";

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { PRESENCE_HEARTBEAT_SECONDS } from '@/lib/hr-presence-core';

// 已登入會員的線上 presence heartbeat：只送 pathname（伺服器端再收斂成
// 區段標籤），不送 query/hash 或任何頁面內容。頁面可見時每 45 秒一次，
// 路由變化與回到前景時立刻補送；分頁切換走 history.pushState 時
// usePathname 不一定更新，所以每次 heartbeat 都讀 window.location.pathname。
export default function HrPresenceHeartbeat() {
  const { status } = useSession();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== 'authenticated') return undefined;
    let stopped = false;
    const send = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      fetch('/api/hr/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pathname: window.location.pathname }),
        keepalive: true,
      }).catch(() => { /* presence 失敗不打擾使用者，下次 heartbeat 再試 */ });
    };
    send();
    const timer = setInterval(send, PRESENCE_HEARTBEAT_SECONDS * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') send(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('popstate', send);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('popstate', send);
    };
  }, [status, pathname]);

  return null;
}

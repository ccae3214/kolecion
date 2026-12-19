// 一次性公告：通知改到 APP 後，透過 LINE 廣播告訴所有好友（會員）。
// 用資料表記錄已送出，伺服器重啟不會重複廣播；失敗只記 log，下次啟動再試。

export const ANNOUNCEMENT_KEY = 'notifications-moved-to-app-2026-12-19-v2';

export const ANNOUNCEMENT_MESSAGES = [
  { type: 'text', text: '📢 克雷迅通知方式變更\n\n系統通知（文件審核、訓練與考試提醒、證件到期、來電與聊天訊息等）已從 LINE 改到克雷迅 APP 網頁，LINE 下方選單也已移除。\n\n請開啟 kolecion.cc，把 APP 加到手機主畫面，並在 APP 裡開啟通知開關，之後就能直接收到通知。LINE 登入不受影響。' },
  { type: 'text', text: '📢 Kolecion notification change\n\nSystem notifications (document review, training and exam reminders, document expiry, calls and chat messages) have moved from LINE to the Kolecion web app, and the LINE menu has been removed.\n\nPlease open kolecion.cc, add the app to your home screen, and turn on notifications in the app to keep receiving alerts. LINE login still works.' },
  { type: 'text', text: '📢 Pagbabago sa abiso ng Kolecion\n\nAng mga system notification (pagsusuri ng dokumento, paalala sa training at exam, pag-expire ng dokumento, tawag at chat) ay inilipat na mula LINE patungo sa Kolecion web app, at tinanggal na ang LINE menu.\n\nBuksan ang kolecion.cc, idagdag ang app sa home screen ng iyong telepono, at i-on ang notifications sa app para patuloy na makatanggap ng abiso. Gumagana pa rin ang LINE login.' },
];

export async function sendLineAnnouncementOnce({
  token = process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN,
  fetchImpl = fetch,
  db = null,
} = {}) {
  if (!token) return { skipped: 'no_token' };
  if (!db) db = (await import('./db.js')).default;
  await db.query(`CREATE TABLE IF NOT EXISTS hr_one_time_announcements (
    key TEXT PRIMARY KEY, sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const claimed = await db.query(
    'INSERT INTO hr_one_time_announcements(key) VALUES($1) ON CONFLICT(key) DO NOTHING RETURNING key',
    [ANNOUNCEMENT_KEY]);
  if (!claimed.rows?.length) return { skipped: 'already_sent' };
  try {
    const res = await fetchImpl('https://api.line.me/v2/bot/message/broadcast', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: ANNOUNCEMENT_MESSAGES }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`line_broadcast_failed_${res.status}`);
  } catch (error) {
    await db.query('DELETE FROM hr_one_time_announcements WHERE key=$1', [ANNOUNCEMENT_KEY]).catch(() => {});
    throw error;
  }
  return { sent: true };
}

let started = false;
export function startLineAnnouncement() {
  if (started) return;
  started = true;
  // 啟動當下資料庫可能還沒就緒：失敗就隔一段時間重試，最多 6 次（成功或已送過就停）。
  const attempt = async (left) => {
    try {
      const result = await sendLineAnnouncementOnce();
      console.log('hr_line_announcement_result', JSON.stringify(result));
    } catch (error) {
      console.error('hr_line_announcement_failed', error?.message || 'Error');
      if (left > 0) setTimeout(() => attempt(left - 1), 30000).unref?.();
    }
  };
  attempt(5);
}

// 安裝 APP＋開啟通知圖文步驟（5 張，放在 public/guide，部署後由 kolecion.cc 提供）。
// Reply 一次最多 5 則訊息，所以自動回覆直接送這 5 張圖（圖上已有中英說明）。
export const GUIDE_IMAGE_MESSAGES = [1, 2, 3, 4, 5].map(n => ({
  type: 'image',
  originalContentUrl: `https://kolecion.cc/guide-img/${n}`,
  previewImageUrl: `https://kolecion.cc/guide-img/${n}`,
}));

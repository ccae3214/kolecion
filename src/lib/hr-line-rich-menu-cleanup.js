// LINE Bot 已停用：伺服器啟動時把官方帳號上所有 rich menu 刪掉，
// 會員原本各自綁定的選單會一併解除（刪除選單即解除所有使用者綁定）。
// 沒有設定 LINE_MESSAGING_CHANNEL_ACCESS_TOKEN 時直接略過；失敗只記 log，不影響啟動。
const API = 'https://api.line.me/v2/bot';

export async function removeAllLineRichMenus({ token = process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN, fetchImpl = fetch } = {}) {
  if (!token) return { skipped: 'no_token', deleted: 0 };
  const headers = { Authorization: `Bearer ${token}` };
  const list = await fetchImpl(`${API}/richmenu/list`, { headers, signal: AbortSignal.timeout(8000) });
  if (!list.ok) throw new Error(`line_rich_menu_list_failed_${list.status}`);
  const menus = (await list.json())?.richmenus || [];
  let deleted = 0;
  for (const menu of menus) {
    if (!menu?.richMenuId) continue;
    const res = await fetchImpl(`${API}/richmenu/${encodeURIComponent(menu.richMenuId)}`, {
      method: 'DELETE', headers, signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`line_rich_menu_delete_failed_${res.status}`);
    deleted += 1;
  }
  // 預設選單（所有好友共用）也解除；沒有設定時 LINE 回 404，視為已解除。
  const def = await fetchImpl(`${API}/user/all/richmenu`, { method: 'DELETE', headers, signal: AbortSignal.timeout(8000) });
  if (!def.ok && def.status !== 404) throw new Error(`line_rich_menu_default_delete_failed_${def.status}`);
  return { deleted };
}

let started = false;
export function startLineRichMenuCleanup() {
  if (started) return;
  started = true;
  removeAllLineRichMenus()
    .then(result => { if (result.deleted) console.log(`hr_line_rich_menu_cleanup_deleted_${result.deleted}`); })
    .catch(error => console.error('hr_line_rich_menu_cleanup_failed', error?.message || 'Error'));
}

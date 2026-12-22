// /api/hr 前端讀取 helper（第四輪第 14 項）：ETag / 304 輪詢合併。
// 管理員 30 秒、會員 60 秒全量重抓時，資料沒變伺服器回 304 空 body，
// 省下整包 JSON 傳輸與前端重渲染；有變才回完整 payload。
// ETag 依 URL 分開存（主 payload 與 per-view 各一份），只存在記憶體，
// 換帳號／登出重新整理頁面就清掉，不會跨身分誤用。
const etags = new Map();

// 回傳 { notModified, body, response }：
//  - notModified=true：伺服器確認沒變，呼叫端保留現有 data 不要 setState。
//  - body：解析好的 JSON（錯誤回應也照樣解析，呼叫端自己看 response.ok）。
export async function fetchHrJson(url = '/api/hr') {
  const headers = {};
  const etag = etags.get(url);
  if (etag) headers['If-None-Match'] = etag;
  const response = await fetch(url, { cache: 'no-store', headers });
  if (response.status === 304) return { notModified: true, body: null, response };
  const nextEtag = response.headers.get('etag');
  if (response.ok && nextEtag) etags.set(url, nextEtag);
  else if (!response.ok) etags.delete(url);
  const body = await response.json().catch(() => ({}));
  return { notModified: false, body, response };
}

// 資料已確定變了（剛送出修改）時清掉 ETag，下一次讀取一定拿完整 payload，
// 不會因為伺服器還沒反映就被 304 擋住畫面更新。
export function invalidateHrEtag(url = '/api/hr') {
  etags.delete(url);
}

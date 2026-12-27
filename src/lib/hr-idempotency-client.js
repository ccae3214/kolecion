// 前端冪等送出：同一個「送出意圖」共用一個 Idempotency-Key。
// 以 url+payload 為意圖識別：送出失敗（網路逾時等）後使用者原封不動重按，
// 沿用同一個 key，後端回第一次的結果、不重複建立；收到任何回應（成功或
// 業務錯誤）就清掉，下一次送出是新意圖、新 key。內容改過自然是新意圖。
const pendingKeys = new Map();

export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function postJsonIdempotent(url, payload) {
  const intent = `${url}\n${JSON.stringify(payload)}`;
  let key = pendingKeys.get(intent);
  if (!key) {
    key = newIdempotencyKey();
    pendingKeys.set(intent, key);
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(payload),
  });
  pendingKeys.delete(intent);
  return response;
}

// 聊天 clientMsgId：同一則訊息意圖（同房間同內容）重送沿用同一個 id，
// 送出成功後清除；之後再傳一模一樣的訊息是新意圖、新 id，不會被擋。
const pendingClientMsgIds = new Map();

export function pendingClientMsgId(intent) {
  let id = pendingClientMsgIds.get(intent);
  if (!id) {
    id = newIdempotencyKey();
    pendingClientMsgIds.set(intent, id);
  }
  return id;
}

export function clearPendingClientMsgId(intent) {
  pendingClientMsgIds.delete(intent);
}

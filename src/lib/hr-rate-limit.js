// 通用滑動視窗限速（記憶體內，伺服器重啟歸零；nginx 另有 IP 限速搭配）。
// 用途：未登入就能呼叫、會建立資料的入口（LINE 交接 start），避免被灌爆 pending 上限。
// key 只存雜湊後的值也可以，這裡直接存呼叫端給的字串（IP），不寫 log。

export function createRateLimiter({ limit, windowMs, maxKeys = 10000 } = {}) {
  const hits = new Map();
  const recent = (key, now) => {
    const list = (hits.get(key) || []).filter(time => now - time < windowMs);
    if (list.length) hits.set(key, list); else hits.delete(key);
    return list;
  };
  return {
    // 回傳 true＝允許（並記錄這次）；false＝超過上限（不記錄，視窗過了自動恢復）。
    allow(key, now = Date.now()) {
      const id = String(key || '').trim();
      if (!id) return true; // 拿不到來源（本機直連）不擋，pending 上限仍是最後防線
      const list = recent(id, now);
      if (list.length >= limit) return false;
      list.push(now);
      hits.set(id, list);
      if (hits.size > maxKeys) hits.delete(hits.keys().next().value);
      return true;
    },
    reset() { hits.clear(); },
  };
}

// LINE 交接 start：同一 IP 10 分鐘最多 30 次。訓練中心共用網路（NAT）下
// 整班同時登入也夠用；單一來源灌爆 pending（上限 2000）則被擋在 30。
export const HANDOFF_START_LIMIT = 30;
export const HANDOFF_START_WINDOW_MS = 10 * 60 * 1000;
export const handoffStartLimiter = createRateLimiter({
  limit: HANDOFF_START_LIMIT,
  windowMs: HANDOFF_START_WINDOW_MS,
});

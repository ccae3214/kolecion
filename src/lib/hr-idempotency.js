// 通用冪等性（Idempotency-Key）：新增類 POST 重送不重複建立。
//
// 設計：前端每次「送出意圖」產生一個 UUID 放在 Idempotency-Key header；
// 網路逾時重送同一意圖時沿用同一個 key（見 hr-idempotency-client.js）。
// 後端先 claim 一列（actor+route+key 唯一），執行完把回應快取進同一列；
// 同 key 重送直接回第一次的回應、不重複執行；同 key 不同內容回 409。
// 沒有帶 key 的舊請求照常運作（向後相容，不擋）。
// 快取 24 小時，claim 時順手清過期列，不另開排程。
import { createHash } from 'node:crypto';

export const IDEMPOTENCY_TTL_HOURS = 24;
// claim 後程序掛掉會留下一列未完成；超過這個時間視為殭屍 claim，允許接手重跑。
export const IDEMPOTENCY_STALE_MINUTES = 5;

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export function validIdempotencyKey(value) {
  return typeof value === 'string' && KEY_PATTERN.test(value);
}

// 穩定序列化：物件鍵排序，內容相同 hash 相同（欄位順序不同不算不同內容）。
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function requestHash(body) {
  return createHash('sha256').update(stableStringify(body ?? null)).digest('hex');
}

const rowsOf = result => (Array.isArray(result) ? result : result?.rows || []);

// claim 結果：
//  { state:'claimed' }                       第一次，呼叫端執行後要 complete/release
//  { state:'replay', status, body }          已完成，回第一次的回應
//  { state:'conflict' }                      同 key 不同內容 → 409
//  { state:'in_progress' }                   同 key 正在執行 → 409 請稍後再試
export async function claimIdempotency(db, { key, actor, route, body }) {
  const hash = requestHash(body);
  await db.query(
    `DELETE FROM hr_idempotency_keys WHERE created_at < NOW() - ($1 || ' hours')::interval`,
    [String(IDEMPOTENCY_TTL_HOURS)],
  ).catch(() => {});
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const inserted = rowsOf(await db.query(
      `INSERT INTO hr_idempotency_keys(actor_key, route, idem_key, request_hash)
       VALUES($1,$2,$3,$4) ON CONFLICT(actor_key, route, idem_key) DO NOTHING
       RETURNING idem_key`,
      [actor, route, key, hash],
    ));
    if (inserted.length) return { state: 'claimed', hash };
    const existing = rowsOf(await db.query(
      `SELECT request_hash, response_status, response_body,
              created_at < NOW() - ($4 || ' minutes')::interval AS stale
       FROM hr_idempotency_keys WHERE actor_key=$1 AND route=$2 AND idem_key=$3`,
      [actor, route, key, String(IDEMPOTENCY_STALE_MINUTES)],
    ))[0];
    if (!existing) continue; // 剛被清掉，重試 claim
    if (existing.request_hash !== hash) return { state: 'conflict' };
    if (existing.response_status != null) {
      return { state: 'replay', status: existing.response_status, body: existing.response_body };
    }
    if (existing.stale) {
      // 殭屍 claim（上次程序中斷）：刪掉後重跑，下一圈重新 claim。
      await db.query(
        `DELETE FROM hr_idempotency_keys
         WHERE actor_key=$1 AND route=$2 AND idem_key=$3 AND response_status IS NULL`,
        [actor, route, key],
      );
      continue;
    }
    return { state: 'in_progress' };
  }
  return { state: 'in_progress' };
}

export async function completeIdempotency(db, { key, actor, route, status, body }) {
  await db.query(
    `UPDATE hr_idempotency_keys SET response_status=$4, response_body=$5::jsonb, completed_at=NOW()
     WHERE actor_key=$1 AND route=$2 AND idem_key=$3`,
    [actor, route, key, status, JSON.stringify(body ?? null)],
  ).catch(() => {});
}

export async function releaseIdempotency(db, { key, actor, route }) {
  await db.query(
    `DELETE FROM hr_idempotency_keys
     WHERE actor_key=$1 AND route=$2 AND idem_key=$3 AND response_status IS NULL`,
    [actor, route, key],
  ).catch(() => {});
}

// 包住一個回傳 { status, body } 的 handler。沒帶（或格式不對的）key 直接執行，
// 行為與加冪等前完全相同。5xx 不快取並釋放 claim，讓重送能真的重跑。
export async function withIdempotency(db, { key, actor, route, body }, handler) {
  if (!validIdempotencyKey(key)) return { ...(await handler()), replayed: false };
  let claim;
  try {
    claim = await claimIdempotency(db, { key, actor, route, body });
  } catch (error) {
    // migration 0004 尚未套用（啟動步驟失敗隔離時）不擋業務：退回無冪等執行。
    if (error?.code === '42P01' || error?.code === '42703') return { ...(await handler()), replayed: false };
    throw error;
  }
  if (claim.state === 'replay') return { status: claim.status, body: claim.body, replayed: true };
  if (claim.state === 'conflict') {
    return { status: 409, body: { error: '同一筆送出識別碼對應到不同內容，請重新整理後再送出。', code: 'idempotency_conflict' }, replayed: false };
  }
  if (claim.state === 'in_progress') {
    return { status: 409, body: { error: '這筆送出正在處理中，請稍後再試。', code: 'idempotency_in_progress' }, replayed: false };
  }
  try {
    const result = await handler();
    if (result.status >= 500) await releaseIdempotency(db, { key, actor, route });
    else await completeIdempotency(db, { key, actor, route, status: result.status, body: result.body });
    return { ...result, replayed: false };
  } catch (error) {
    await releaseIdempotency(db, { key, actor, route });
    throw error;
  }
}

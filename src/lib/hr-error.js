// 錯誤現形（系統盲點 7）：依 PostgreSQL / Node error code 分類，
// 不猜基礎設施。2026-12-23 migration 失敗被訊息誤導成「PostgreSQL 未啟動」，
// 就是任何錯誤都長同一句話的結果；這裡只有連線類 code 才說連不上資料庫，
// schema 類（缺表/缺欄位）明說是資料結構異常，其餘不下診斷、只給下一步。
// 純函式、無相依，方便單元測試；logError 是全站共用的錯誤記錄格式。

const CONNECTION_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT',
  'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
  '57P03', // cannot_connect_now（DB 還在啟動/復原中）
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
]);
const SCHEMA_CODES = new Set([
  '42P01', // undefined_table
  '42703', // undefined_column
  '42883', // undefined_function
  '42P02', // undefined_parameter
  '42704', // undefined_object
  '3F000', // invalid_schema_name
]);
const AUTH_CODES = new Set(['28P01', '28000']); // invalid_password / invalid_authorization_specification
const BUSY_CODES = new Set(['53300', '53400']); // too_many_connections / configuration_limit_exceeded
const TIMEOUT_CODES = new Set(['57014', '55P03']); // query_canceled / lock_not_available
const CONFLICT_CODES = new Set(['40001', '40P01']); // serialization_failure / deadlock_detected

const CATEGORIES = {
  db_connection: { status: 503, message: '目前連不上資料庫，資料暫時讀不到。請稍後再試；若持續發生，請通知管理員查看伺服器紀錄。' },
  db_schema: { status: 503, message: '系統資料結構異常（可能是更新未完成），資料暫時讀不到。請通知管理員查看伺服器紀錄，不要重複送出。' },
  db_auth: { status: 503, message: '資料庫驗證失敗，資料暫時讀不到。請通知管理員檢查伺服器設定。' },
  db_busy: { status: 503, message: '系統目前忙碌（資料庫連線已滿），請稍後再試。' },
  db_timeout: { status: 503, message: '讀取資料逾時，請稍後再試；若持續發生，請通知管理員查看伺服器紀錄。' },
  db_conflict: { status: 409, message: '資料剛被其他操作更新，請重新整理後再試。' },
  db_constraint: { status: 409, message: '資料不符合系統規則（可能已存在或關聯資料不存在），請重新整理後確認再送出。' },
  unknown: { status: 500, message: '讀取資料失敗，原因不明。請稍後再試；若持續發生，請通知管理員查看伺服器紀錄。' },
};

export function classifyError(error) {
  const code = typeof error?.code === 'string' && error.code ? error.code : null;
  let category = 'unknown';
  if (code) {
    if (CONNECTION_CODES.has(code) || code.startsWith('08')) category = 'db_connection'; // 08xxx = connection_exception 類
    else if (SCHEMA_CODES.has(code)) category = 'db_schema';
    else if (AUTH_CODES.has(code)) category = 'db_auth';
    else if (BUSY_CODES.has(code)) category = 'db_busy';
    else if (TIMEOUT_CODES.has(code)) category = 'db_timeout';
    else if (CONFLICT_CODES.has(code)) category = 'db_conflict';
    else if (code.startsWith('23')) category = 'db_constraint'; // 23xxx = integrity_constraint_violation 類
  }
  return { category, code, ...CATEGORIES[category] };
}

// 給已登入使用者的錯誤回應 body：訊息依分類，附 category/code 讓使用者回報時
// 管理員能直接對 log。公開 endpoint 不要用這個（會洩漏 code），見 hr-readiness。
export function errorEnvelope(error, { fallbackMessage } = {}) {
  const classified = classifyError(error);
  return {
    error: classified.category === 'unknown' && fallbackMessage ? fallbackMessage : classified.message,
    errorCategory: classified.category,
    errorCode: classified.code,
    status: classified.status,
  };
}

// 共用 log：一定記 code + message（以前多數只記 error name，正式環境查不到原因）。
// 輸出單行 JSON，方便在 docker logs 裡 grep event 名稱。
export function logError(event, error, extra = {}, logger = console) {
  const classified = classifyError(error);
  logger.error(JSON.stringify({
    event,
    category: classified.category,
    code: classified.code,
    name: error?.name || 'Error',
    message: String(error?.message || error || '').slice(0, 500),
    ...extra,
  }));
}

// 降級查詢標記：區塊查詢失敗回空時，payload 要帶 degraded 清單，
// 前端顯示橫幅，不要讓「讀不到」冒充「沒資料」。
export function createDegradedTracker() {
  const sections = [];
  return {
    mark(section, error) {
      if (sections.some(item => item.section === section)) return;
      const classified = classifyError(error);
      sections.push({ section, category: classified.category, code: classified.code });
    },
    list() { return [...sections]; },
    get degraded() { return sections.length > 0; },
  };
}

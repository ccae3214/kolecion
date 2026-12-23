// Audit 寫入失敗計數告警（盲點 15）：五套操作紀錄（系統管理員／仲介／
// 訓練中心／工作者／雇主）寫入失敗原本只 console.error 吞掉，紀錄缺段
// 無跡可查。現在每次失敗都計數：
// - 程序內計數（同步、DB 掛掉時也記得到，重啟歸零）；
// - 持久計數寫 hr_system_meta（key=audit_write_failures:<kind>），
//   重啟後系統狀態頁仍看得到累計與最後失敗時間／錯誤碼。
// 計數本身失敗絕不影響原本操作（fire-and-forget、吞錯）。
// 不存操作內容，只存次數、時間與錯誤碼。
import pool from '@/lib/db';

export const AUDIT_FAILURE_KINDS = ['admin', 'agency', 'training_center', 'worker', 'employer'];

const memory = new Map(); // kind -> { count, lastAt, lastErrorCode }

const errorCodeOf = error => String(error?.code || error?.name || 'Error').slice(0, 80);
const metaKey = kind => `audit_write_failures:${kind}`;

// 記錄一次 audit 寫入失敗。回傳持久化 promise（測試可 await；
// 一般呼叫端不用等，失敗已在程序內計數）。
export function recordAuditFailure(kind, error, { db = pool, now = new Date() } = {}) {
  const safeKind = AUDIT_FAILURE_KINDS.includes(kind) ? kind : 'admin';
  const entry = memory.get(safeKind) || { count: 0, lastAt: null, lastErrorCode: '' };
  entry.count += 1;
  entry.lastAt = now.toISOString();
  entry.lastErrorCode = errorCodeOf(error);
  memory.set(safeKind, entry);
  // log 名稱沿用舊的 hr_audit_write_failed（既有 log 監控不用改），後面帶種類與累計數。
  console.error('hr_audit_write_failed', safeKind, entry.count, entry.lastErrorCode);
  return (async () => {
    try {
      await db.query(`CREATE TABLE IF NOT EXISTS hr_system_meta (
        key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await db.query(`INSERT INTO hr_system_meta(key,value,detail,updated_at)
          VALUES($1,'1',$2,NOW())
        ON CONFLICT(key) DO UPDATE SET
          value=(COALESCE(NULLIF(hr_system_meta.value,'')::bigint,0)+1)::text,
          detail=EXCLUDED.detail, updated_at=NOW()`,
      [metaKey(safeKind), entry.lastErrorCode]);
    } catch { /* DB 本身出問題時持久計數寫不進去，程序內計數仍在 */ }
  })();
}

// 系統狀態頁用：每套 audit 的累計失敗次數（持久與程序內取大者——
// DB 掛掉期間的失敗只在程序內，重啟前的失敗只在持久層，兩邊都要現形）、
// 最後失敗時間與錯誤碼。db 可注入假 pool 測試。
export async function auditFailureSummary(db = pool) {
  let persisted = new Map();
  try {
    const { rows } = await db.query(
      "SELECT key,value,detail,updated_at FROM hr_system_meta WHERE key LIKE 'audit_write_failures:%'");
    persisted = new Map((rows || []).map(row => [row.key.slice('audit_write_failures:'.length), row]));
  } catch { /* meta 表還沒建：只回程序內計數 */ }
  return AUDIT_FAILURE_KINDS.map(kind => {
    const row = persisted.get(kind);
    const mem = memory.get(kind);
    const persistedCount = Number(row?.value || 0) || 0;
    const memoryCount = mem?.count || 0;
    const lastAt = [row?.updated_at ? new Date(row.updated_at).toISOString() : null, mem?.lastAt || null]
      .filter(Boolean).sort().at(-1) || null;
    return {
      kind,
      count: Math.max(persistedCount, memoryCount),
      persistedCount,
      processCount: memoryCount,
      lastAt,
      lastErrorCode: (mem && mem.lastAt === lastAt ? mem.lastErrorCode : row?.detail) || mem?.lastErrorCode || '',
    };
  });
}

// 測試用：清掉程序內計數。
export function resetAuditFailureCounts() {
  memory.clear();
}

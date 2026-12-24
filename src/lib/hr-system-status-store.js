// 系統狀態頁資料層（第四輪第 12 項）：job 執行紀錄、通知 outbox、遷移水位、
// 最後備份時間、OCR 佇列與一致性漂移計數，管理員一頁看。
// 容量區塊（盲點 19/20）：DB 總大小、Top 10 大表、加密檔案（BYTEA）表合計與佔比、
// 最近備份大小／耗時。只進管理員系統狀態頁，不進公開的 /api/health。
// 每個區塊獨立 try/catch：某張表還沒建（新環境）時該區塊回 null，不整頁失敗。
import pool from '@/lib/db';
import { ensureJobRunsSchema, KNOWN_JOBS } from './hr-job-runs-store.js';
import { migrationRegistryStatus } from './hr-migration-watermark.js';
import { retentionSummary } from './hr-retention-store.js';
import { caseArrivedSql } from './hr-step-source.js';
import { auditFailureSummary } from './hr-audit-failures.js';
import { logError } from './hr-error.js';

const rowsOf = result => result?.rows || [];
const num = value => (value == null ? null : Number(value));
// 容量／備份數字只接受非負有限值；缺來源或值壞掉一律 null，不捏造。
const nonNegativeNum = value => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
const sharePercent = (part, total) => (
  part == null || !total ? null : Math.round((part / total) * 10000) / 100
);

// 有 encrypted_data BYTEA 欄位的加密檔案表（grep 確認：hr-schema.js 文件／聊天附件、
// hr-worker-photo.js 照片、hr-employer-documents.js 雇主文件、
// hr-agency-records.js 機構紀錄、hr-agency-profile.js 機構證照）。
export const BYTEA_TABLES = [
  'hr_document_files',
  'hr_chat_attachments',
  'hr_worker_photos',
  'hr_employer_documents',
  'hr_agency_records',
  'hr_agency_certificates',
];

// DB 容量：總大小＋public schema Top 10 大表＋BYTEA 表合計／佔比。
// 表大小用 pg_total_relation_size（含 heap、TOAST、索引），只讀 catalog，
// 不掃 encrypted_data 算 octet_length——檔案長大後狀態頁才不會越開越慢；
// 代價是合計含索引等 overhead，不是純檔案內容大小，畫面會明講。
// BYTEA 表還沒建（新環境、功能未用）時該表明細回 null，合計只加已存在的表並
// 以 complete=false 標記不完整，不把缺表當 0 騙人。
export async function databaseSummary(db) {
  const [totalRows, largestRows, byteaRows] = await Promise.all([
    db.query('SELECT pg_database_size(current_database())::bigint AS total_bytes').then(rowsOf),
    db.query(`SELECT c.relname AS table_name, pg_total_relation_size(c.oid)::bigint AS total_bytes
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'm')
      ORDER BY pg_total_relation_size(c.oid) DESC, c.relname ASC
      LIMIT 10`).then(rowsOf),
    db.query(`SELECT spec.table_name,
        CASE WHEN c.oid IS NULL THEN NULL
             ELSE pg_total_relation_size(c.oid)::bigint END AS total_bytes
      FROM (VALUES ${BYTEA_TABLES.map((table, index) => `(${index}, '${table}'::text)`).join(', ')})
        AS spec(ord, table_name)
      LEFT JOIN pg_namespace n ON n.nspname = 'public'
      LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = spec.table_name
        AND c.relkind IN ('r', 'm')
      ORDER BY spec.ord`).then(rowsOf),
  ]);
  const totalBytes = nonNegativeNum(totalRows[0]?.total_bytes);
  const byteaByTable = new Map(byteaRows.map(row => [row.table_name, nonNegativeNum(row.total_bytes)]));
  const byteaTables = BYTEA_TABLES.map(table => {
    const tableBytes = byteaByTable.has(table) ? byteaByTable.get(table) : null;
    return { table, totalBytes: tableBytes, sharePercent: sharePercent(tableBytes, totalBytes) };
  });
  const present = byteaTables.filter(row => row.totalBytes != null);
  const byteaTotalBytes = present.length
    ? present.reduce((sum, row) => sum + row.totalBytes, 0)
    : null;
  return {
    totalBytes,
    largestTables: largestRows.map(row => {
      const tableBytes = nonNegativeNum(row.total_bytes);
      return {
        table: row.table_name,
        totalBytes: tableBytes,
        sharePercent: sharePercent(tableBytes, totalBytes),
      };
    }),
    bytea: {
      totalBytes: byteaTotalBytes,
      sharePercent: sharePercent(byteaTotalBytes, totalBytes),
      complete: present.length === BYTEA_TABLES.length,
      tables: byteaTables,
    },
  };
}

// 一致性漂移檢查：只計數、不改資料。每一項都是「依業務規則不該存在」的組合，
// 數字 > 0 代表需要人工確認（不是自動修復清單）。
export const DRIFT_CHECKS = [
  ['closed_not_arrived', `SELECT count(*)::int AS n FROM hr_cases c WHERE c.status='closed'
    AND NOT ${caseArrivedSql('c')}`],
  ['completed_stage_not_arrived', `SELECT count(*)::int AS n FROM hr_cases c WHERE c.stage='completed' AND c.status<>'closed'
    AND NOT ${caseArrivedSql('c')}`],
  // 步驟投影漂移（第 16 項）：進行中案件投影與工作者層不一致，或工作者層有值但投影缺列。
  ['step_projection_drift', `SELECT count(*)::int AS n FROM hr_application_steps s
    JOIN hr_cases c ON c.id=s.case_id AND c.status<>'closed'
    JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id AND w.step_key=s.step_key
    WHERE (s.started_on,s.completed_on,s.note,s.detail) IS DISTINCT FROM (w.started_on,w.completed_on,w.note,w.detail)`],
  ['step_projection_missing', `SELECT count(*)::int AS n FROM hr_worker_progress_steps w
    JOIN hr_cases c ON c.worker_id=w.worker_id AND c.status<>'closed'
    WHERE (w.started_on IS NOT NULL OR w.completed_on IS NOT NULL OR w.note<>'' OR w.detail<>'')
      AND NOT EXISTS (SELECT 1 FROM hr_application_steps s WHERE s.case_id=c.id AND s.step_key=w.step_key)`],
  // 體檢／訓練狀態投影漂移（盲點 15）：工作者層 trigger 投影到進行中案件，
  // 不一致代表有人直接寫了案件層或 trigger 沒生效。原本只在啟動 log 出現。
  ['health_projection_drift', `SELECT count(*)::int AS n FROM hr_cases c
    JOIN hr_worker_health_training h ON h.worker_id=c.worker_id
    WHERE c.status<>'closed'
      AND (c.medical_status IS DISTINCT FROM h.medical_status
        OR c.training_status IS DISTINCT FROM h.training_status)`],
  ['passed_without_case', `SELECT count(*)::int AS n FROM hr_job_order_candidates
    WHERE status='passed' AND case_id IS NULL`],
  ['order_filled_below_headcount', `SELECT count(*)::int AS n FROM hr_job_orders o WHERE o.status='filled'
    AND (SELECT count(*) FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
      JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
      WHERE oa.job_order_id=o.id AND c.status='passed') < o.headcount`],
  ['order_open_at_headcount', `SELECT count(*)::int AS n FROM hr_job_orders o WHERE o.status='open'
    AND (SELECT count(*) FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
      JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
      WHERE oa.job_order_id=o.id AND c.status='passed') >= o.headcount`],
  ['certified_without_record', `SELECT count(*)::int AS n FROM hr_worker_health_training h
    WHERE h.training_status='certified'
      AND NOT EXISTS(SELECT 1 FROM hr_tc_certification_records r WHERE r.worker_id=h.worker_id AND r.status='obtained')`],
  ['member_worker_active_mismatch', `SELECT count(*)::int AS n FROM hr_members m JOIN hr_workers w ON w.id=m.worker_id
    WHERE m.deleted_at IS NULL AND m.active <> (w.status='active')`],
];

async function jobSummaries(db) {
  const latest = rowsOf(await db.query(`SELECT DISTINCT ON (job_name) job_name,status,started_at,finished_at,
      duration_ms,sent_count,detail,error_code
    FROM hr_job_runs ORDER BY job_name, id DESC`));
  const lastOk = rowsOf(await db.query(`SELECT job_name, MAX(finished_at) AS at FROM hr_job_runs
    WHERE status='success' GROUP BY job_name`));
  const lastFail = rowsOf(await db.query(`SELECT job_name, MAX(finished_at) AS at FROM hr_job_runs
    WHERE status='failed' GROUP BY job_name`));
  const day = rowsOf(await db.query(`SELECT job_name, count(*)::int AS runs,
      count(*) FILTER (WHERE status='failed')::int AS failures,
      COALESCE(SUM(sent_count),0)::int AS sent
    FROM hr_job_runs WHERE started_at > NOW() - INTERVAL '24 hours' GROUP BY job_name`));
  const byName = new Map(latest.map(row => [row.job_name, row]));
  const okBy = new Map(lastOk.map(row => [row.job_name, row.at]));
  const failBy = new Map(lastFail.map(row => [row.job_name, row.at]));
  const dayBy = new Map(day.map(row => [row.job_name, row]));
  const names = [...new Set([...KNOWN_JOBS, ...byName.keys()])];
  return names.map(name => {
    const row = byName.get(name);
    const stats = dayBy.get(name);
    return {
      name,
      status: row?.status || null,
      lastRunAt: row?.started_at || null,
      lastFinishedAt: row?.finished_at || null,
      durationMs: num(row?.duration_ms),
      sentCount: num(row?.sent_count),
      detail: row?.detail || '',
      errorCode: row?.error_code || '',
      lastSuccessAt: okBy.get(name) || null,
      lastFailureAt: failBy.get(name) || null,
      runs24h: stats?.runs || 0,
      failures24h: stats?.failures || 0,
      sent24h: stats?.sent || 0,
    };
  });
}

async function outboxSummary(db) {
  const counts = rowsOf(await db.query(`SELECT status, count(*)::int AS n FROM hr_notification_outbox GROUP BY status`));
  const byStatus = Object.fromEntries(counts.map(row => [row.status, row.n]));
  const extra = rowsOf(await db.query(`SELECT
      count(*) FILTER (WHERE status='sent' AND sent_at > NOW() - INTERVAL '24 hours')::int AS sent_24h,
      MIN(created_at) FILTER (WHERE status IN ('pending','retry')) AS oldest_waiting_at,
      MAX(updated_at) FILTER (WHERE status='failed') AS last_failed_at
    FROM hr_notification_outbox`))[0] || {};
  return {
    pending: byStatus.pending || 0,
    retry: byStatus.retry || 0,
    processing: byStatus.processing || 0,
    failed: byStatus.failed || 0,
    sent24h: extra.sent_24h || 0,
    oldestWaitingAt: extra.oldest_waiting_at || null,
    lastFailedAt: extra.last_failed_at || null,
  };
}

async function migrationSummary(db) {
  let watermarks = [];
  try {
    watermarks = rowsOf(await db.query(
      'SELECT key,version,detail,applied_at FROM hr_migration_watermarks ORDER BY applied_at DESC, key'))
      .map(row => ({ key: row.key, version: row.version, detail: row.detail || '', appliedAt: row.applied_at }));
  } catch { /* 水位表還沒建 */ }
  let history = [];
  try {
    history = rowsOf(await db.query(
      'SELECT key,version,status,detail,duration_ms,applied_at FROM hr_migration_history ORDER BY id DESC LIMIT 50'))
      .map(row => ({ key: row.key, version: row.version, status: row.status, detail: row.detail || '',
        durationMs: num(row.duration_ms), appliedAt: row.applied_at }));
  } catch { /* 歷史表還沒建 */ }
  const last = rowsOf(await db.query(`SELECT status,started_at,finished_at,duration_ms,detail,error_code
    FROM hr_job_runs WHERE job_name='startup-migrations' ORDER BY id DESC LIMIT 1`))[0] || null;
  return {
    watermarks,
    registry: migrationRegistryStatus(watermarks),
    history,
    lastRun: last ? {
      status: last.status, startedAt: last.started_at, finishedAt: last.finished_at,
      durationMs: num(last.duration_ms), detail: last.detail || '', errorCode: last.error_code || '',
    } : null,
  };
}

// 備份時間來源順序：備份腳本寫入的 hr_system_meta → HR_LAST_BACKUP_AT 環境變數 →
// HR_BACKUP_DIR 資料夾最新檔案。都沒有＝未設定（畫面明講，不假裝有備份）。
// 大小／耗時（盲點 19/20）：備份腳本同批寫入 last_backup_size_bytes／
// last_backup_duration_ms（主資料庫 dump 檔大小與 pg_dump＋驗證耗時）；
// 舊紀錄沒有大小時，若 HR_BACKUP_DIR 找得到 detail 指的那個檔就 stat 補大小，
// 耗時無來源回 null。env 來源沒有對應檔案，大小／耗時一律 null，不混來源湊數；
// directory 來源大小取最新檔 stat，耗時同樣 null（mtime 不是耗時）。
export async function backupSummary(db, { env = process.env, readdirImpl = null, statImpl = null } = {}) {
  const statFile = async path => {
    const fs = await import('node:fs/promises');
    return (statImpl || fs.stat)(path);
  };
  try {
    const rows = rowsOf(await db.query(
      "SELECT key,value,detail,updated_at FROM hr_system_meta WHERE key IN ('last_backup_at','last_backup_size_bytes','last_backup_duration_ms')"));
    const meta = new Map(rows.map(row => [row.key, row]));
    const row = meta.get('last_backup_at');
    if (row?.value) {
      let sizeBytes = nonNegativeNum(meta.get('last_backup_size_bytes')?.value);
      const durationMs = nonNegativeNum(meta.get('last_backup_duration_ms')?.value);
      if (sizeBytes == null && env.HR_BACKUP_DIR && row.detail) {
        // detail 是備份腳本寫的檔名；只取 basename，避免紀錄被改成路徑跳出備份資料夾。
        const name = String(row.detail).split(/[\\/]/).pop();
        if (name && name !== '.' && name !== '..') {
          const info = await statFile(`${env.HR_BACKUP_DIR}/${name}`).catch(() => null);
          if (info && (!info.isFile || info.isFile())) sizeBytes = nonNegativeNum(info.size);
        }
      }
      return {
        configured: true, lastBackupAt: row.value, detail: row.detail || '', source: 'record',
        sizeBytes: sizeBytes == null ? null : Math.round(sizeBytes),
        durationMs: durationMs == null ? null : Math.round(durationMs),
      };
    }
  } catch { /* meta 表還沒建 */ }
  if (env.HR_LAST_BACKUP_AT) {
    return {
      configured: true, lastBackupAt: env.HR_LAST_BACKUP_AT, detail: '', source: 'env',
      sizeBytes: null, durationMs: null,
    };
  }
  if (env.HR_BACKUP_DIR) {
    try {
      const fs = await import('node:fs/promises');
      const readdir = readdirImpl || fs.readdir;
      const stat = statImpl || fs.stat;
      const names = (await readdir(env.HR_BACKUP_DIR)).filter(name => !name.endsWith('.partial'));
      let newest = null;
      for (const name of names) {
        const info = await stat(`${env.HR_BACKUP_DIR}/${name}`).catch(() => null);
        if (info?.isFile?.() && (!newest || info.mtime > newest.mtime)) {
          newest = { name, mtime: info.mtime, size: nonNegativeNum(info.size) };
        }
      }
      if (newest) {
        return {
          configured: true, lastBackupAt: newest.mtime.toISOString(), detail: newest.name,
          source: 'directory', sizeBytes: newest.size, durationMs: null,
        };
      }
      return { configured: true, lastBackupAt: null, detail: '', source: 'directory', sizeBytes: null, durationMs: null };
    } catch {
      return { configured: true, lastBackupAt: null, detail: '', source: 'directory', sizeBytes: null, durationMs: null };
    }
  }
  return { configured: false, lastBackupAt: null, detail: '', source: null, sizeBytes: null, durationMs: null };
}

async function ocrSummary(db) {
  const counts = rowsOf(await db.query(`SELECT status, count(*)::int AS n FROM hr_document_checks GROUP BY status`));
  const byStatus = Object.fromEntries(counts.map(row => [row.status, row.n]));
  const extra = rowsOf(await db.query(`SELECT
      count(*) FILTER (WHERE status='done' AND updated_at > NOW() - INTERVAL '24 hours')::int AS done_24h,
      MIN(created_at) FILTER (WHERE status='pending') AS oldest_pending_at
    FROM hr_document_checks`))[0] || {};
  return {
    pending: byStatus.pending || 0,
    running: byStatus.running || 0,
    failed: byStatus.failed || 0,
    done24h: extra.done_24h || 0,
    oldestPendingAt: extra.oldest_pending_at || null,
  };
}

async function driftSummary(db) {
  const results = [];
  for (const [key, sql] of DRIFT_CHECKS) {
    try {
      const row = rowsOf(await db.query(sql))[0];
      results.push({ key, count: Number(row?.n || 0) });
    } catch {
      results.push({ key, count: null });
    }
  }
  return results;
}

// 文件舊版本盤點（盲點 20 第 3 項，dry-run）：只統計、不刪除任何東西，
// 先看被取代舊版佔多少空間，再決定要不要訂清理政策。
// 「被取代」定義（依實際 schema，hr-schema.js）：
// - hr_document_submissions 本身沒有 status 欄位；核准狀態在
//   hr_document_reviews.decision（'approved'／'returned'，UNIQUE(submission_id)），
//   沒有 review 列＝尚未審核。requirement 本身的狀態在 hr_worker_documents.status，
//   但那是「目前這一版」的狀態，不能拿來判斷某一舊版有沒有被核准。
// - 被取代＝同 requirement_id 下 version_number 不是最大值（非最新版），
//   且該版未核准（decision 為 'returned' 或尚無 review）。
//   已核准的舊版一律不列入：它是核准證據（文件 zip 取最新已核准版），
//   就算之後又上傳新版，也先保留。
// - 大小用 hr_document_files.size_bytes（上傳時記的原始檔大小，
//   AES-256-GCM 密文長度與明文相同，encrypted_data 實際佔用約等於它）；
//   沒有 file 列的 submission 計 0 bytes 並另外計數，方便看出資料不一致。
// - 年份以 Asia/Taipei 的 created_at 年份計（與狀態頁顯示時區一致）。
// - 總量分母只含 hr_document_files（工作者必要文件），不含聊天附件、
//   雇主文件等其他加密檔案表。
const DOCUMENT_VERSION_CLASSIFIED_SQL = `WITH classified AS (
  SELECT s.created_at,
    COALESCE(f.size_bytes, 0)::bigint AS bytes,
    (f.submission_id IS NULL) AS missing_file,
    v.decision,
    (s.version_number < MAX(s.version_number) OVER (PARTITION BY s.requirement_id)
      AND v.decision IS DISTINCT FROM 'approved') AS superseded
  FROM hr_document_submissions s
  LEFT JOIN hr_document_files f ON f.submission_id = s.id
  LEFT JOIN LATERAL (SELECT decision FROM hr_document_reviews
    WHERE submission_id = s.id ORDER BY id DESC LIMIT 1) v ON TRUE
)`;

export async function documentVersionInventory(db) {
  const totals = rowsOf(await db.query(`${DOCUMENT_VERSION_CLASSIFIED_SQL}
    SELECT count(*)::int AS total_count,
      COALESCE(SUM(bytes), 0)::bigint AS total_bytes,
      count(*) FILTER (WHERE superseded)::int AS superseded_count,
      COALESCE(SUM(bytes) FILTER (WHERE superseded), 0)::bigint AS superseded_bytes,
      count(*) FILTER (WHERE superseded AND decision = 'returned')::int AS superseded_returned,
      count(*) FILTER (WHERE superseded AND decision IS NULL)::int AS superseded_unreviewed,
      count(*) FILTER (WHERE superseded AND missing_file)::int AS superseded_missing_file
    FROM classified`))[0] || {};
  const byYear = rowsOf(await db.query(`${DOCUMENT_VERSION_CLASSIFIED_SQL}
    SELECT EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Taipei')::int AS year,
      count(*)::int AS n,
      COALESCE(SUM(bytes), 0)::bigint AS bytes
    FROM classified WHERE superseded
    GROUP BY year ORDER BY year`))
    .map(row => ({ year: num(row.year), count: num(row.n) || 0, bytes: num(row.bytes) || 0 }));
  const totalBytes = num(totals.total_bytes) || 0;
  const supersededBytes = num(totals.superseded_bytes) || 0;
  return {
    dryRun: true,
    totalCount: num(totals.total_count) || 0,
    totalBytes,
    supersededCount: num(totals.superseded_count) || 0,
    supersededBytes,
    supersededReturned: num(totals.superseded_returned) || 0,
    supersededUnreviewed: num(totals.superseded_unreviewed) || 0,
    supersededMissingFile: num(totals.superseded_missing_file) || 0,
    // 佔文件總 bytes 比例（百分比，取一位小數）；總量為 0 時回 null，不假裝 0%。
    supersededSharePercent: totalBytes > 0
      ? Math.round((supersededBytes / totalBytes) * 1000) / 10
      : null,
    byYear,
  };
}

// 最近一次每日漂移檢查（hr-drift-check-store.js 寫入 hr_job_runs）：
// 狀態頁除了即時計數，也要看得到「每日檢查有沒有在跑、上次結果」。
async function driftLastCheck(db) {
  const row = rowsOf(await db.query(`SELECT status,started_at,finished_at,detail,error_code
    FROM hr_job_runs WHERE job_name='drift-check' ORDER BY id DESC LIMIT 1`))[0];
  if (!row) return null;
  let totalDrift = null;
  try { totalDrift = num(JSON.parse(row.detail || '{}').totalDrift); } catch { /* 舊紀錄 detail 非 JSON */ }
  return {
    status: row.status, startedAt: row.started_at, finishedAt: row.finished_at,
    totalDrift, errorCode: row.error_code || '',
  };
}

// 區塊查詢失敗回 null 讓整頁不倒，但要 log 並把區塊名收集進 errors，
// 狀態頁才能區分「無資料」與「查詢爆掉」，不再靜默。
const settle = async (section, fn, errors) => {
  try { return await fn(); } catch (error) {
    logError('hr_system_status_section_failed', error, { section });
    errors.push(section);
    return null;
  }
};

export async function getSystemStatus({ db = pool, env = process.env } = {}) {
  const errors = [];
  await settle('ensureJobRunsSchema', () => ensureJobRunsSchema(db), errors);
  const [jobs, outbox, migrations, backup, database, ocr, drift, retention, auditFailures, lastDriftCheck, documentVersions] = await Promise.all([
    settle('jobs', () => jobSummaries(db), errors),
    settle('outbox', () => outboxSummary(db), errors),
    settle('migrations', () => migrationSummary(db), errors),
    settle('backup', () => backupSummary(db, { env }), errors),
    settle('database', () => databaseSummary(db), errors),
    settle('ocr', () => ocrSummary(db), errors),
    driftSummary(db),
    settle('retention', () => retentionSummary(db), errors),
    settle('auditFailures', () => auditFailureSummary(db), errors),
    settle('driftLastCheck', () => driftLastCheck(db), errors),
    settle('documentVersions', () => documentVersionInventory(db), errors),
  ]);
  return {
    generatedAt: new Date().toISOString(), jobs, outbox, migrations, backup, database, ocr, drift, retention,
    auditFailures, driftLastCheck: lastDriftCheck, documentVersions, errors,
  };
}

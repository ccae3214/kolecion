// 系統狀態頁資料層（第四輪第 12 項）：job 執行紀錄、通知 outbox、遷移水位、
// 最後備份時間、OCR 佇列與一致性漂移計數，管理員一頁看。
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
export async function backupSummary(db, { env = process.env, readdirImpl = null, statImpl = null } = {}) {
  try {
    const row = rowsOf(await db.query(
      "SELECT value,detail,updated_at FROM hr_system_meta WHERE key='last_backup_at'"))[0];
    if (row?.value) return { configured: true, lastBackupAt: row.value, detail: row.detail || '', source: 'record' };
  } catch { /* meta 表還沒建 */ }
  if (env.HR_LAST_BACKUP_AT) {
    return { configured: true, lastBackupAt: env.HR_LAST_BACKUP_AT, detail: '', source: 'env' };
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
        if (info?.isFile?.() && (!newest || info.mtime > newest.mtime)) newest = { name, mtime: info.mtime };
      }
      if (newest) return { configured: true, lastBackupAt: newest.mtime.toISOString(), detail: newest.name, source: 'directory' };
      return { configured: true, lastBackupAt: null, detail: '', source: 'directory' };
    } catch {
      return { configured: true, lastBackupAt: null, detail: '', source: 'directory' };
    }
  }
  return { configured: false, lastBackupAt: null, detail: '', source: null };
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
  const [jobs, outbox, migrations, backup, ocr, drift, retention, auditFailures, lastDriftCheck] = await Promise.all([
    settle('jobs', () => jobSummaries(db), errors),
    settle('outbox', () => outboxSummary(db), errors),
    settle('migrations', () => migrationSummary(db), errors),
    settle('backup', () => backupSummary(db, { env }), errors),
    settle('ocr', () => ocrSummary(db), errors),
    driftSummary(db),
    settle('retention', () => retentionSummary(db), errors),
    settle('auditFailures', () => auditFailureSummary(db), errors),
    settle('driftLastCheck', () => driftLastCheck(db), errors),
  ]);
  return {
    generatedAt: new Date().toISOString(), jobs, outbox, migrations, backup, ocr, drift, retention,
    auditFailures, driftLastCheck: lastDriftCheck, errors,
  };
}

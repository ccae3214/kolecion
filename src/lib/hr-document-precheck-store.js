// 個人文件 OCR 預檢的資料層與背景佇列。
// 流程：上傳成功（同一個交易內）登記一筆 pending → 背景工作逐筆取出、解密、OCR、套規則 → 存下提示。
// - 只存提示與最少量的讀出欄位（到期日、遮蔽後的證件號碼），不存 OCR 全文。
// - 一次只跑一份（OCR 吃 CPU），用 FOR UPDATE SKIP LOCKED 認領，多個行程同時跑也不會重複處理。
// - 護照（新護照）MRZ 檢查碼正確時，若工作者的「護照到期日」還沒填，自動填入；已填且不同只提示，不覆蓋。
// 關閉：HR_DOCUMENT_PRECHECK=off（上傳照常，只是不做預檢）。
import { createDecipheriv } from 'node:crypto';
import pool from '@/lib/db';
import { migrateOnce } from './migrate-once.js';
import { taipeiToday } from './hr-expiry-reminders.js';
import { markLateBirthRegistration } from './hr-requirements.js';
import { recordJobOutcome } from './hr-job-runs-store.js';
import { precheckDocument, precheckForAudience, precheckLevel, PRECHECK_VERSION } from './hr-document-precheck.js';

const MAX_ATTEMPTS = 3;
const STALE_RUNNING = '15 minutes';
export const AUTOFILL_TYPES = new Set(['passport_new']); // 舊護照的到期日不是目前護照的到期日，不自動填
export const AUTOFILL_STEP = 'passport_expiry';
export const AUTOFILL_ACTOR = 'OCR 預檢（護照 MRZ）';
const SHEET_TYPES = new Set(['e_registration', 'dmw_info_sheet']);

export const documentPrecheckEnabled = (env = process.env) => env.HR_DOCUMENT_PRECHECK !== 'off';

export function ensureDocumentCheckSchema(db = pool) {
  return migrateOnce('hr-document-checks', async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS hr_document_checks (
      submission_id BIGINT PRIMARY KEY REFERENCES hr_document_submissions(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      level TEXT CHECK (level IN ('pass','warn','info')),
      findings JSONB NOT NULL DEFAULT '[]'::jsonb,
      extracted JSONB NOT NULL DEFAULT '{}'::jsonb,
      autofill JSONB,
      version INTEGER,
      ocr_ms INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query("CREATE INDEX IF NOT EXISTS hr_document_checks_open_idx ON hr_document_checks(created_at) WHERE status IN ('pending','running')");
  });
}

// 在上傳的交易裡呼叫（client 為同一個交易），確保「有檔案就一定有一筆待預檢」
export async function enqueueDocumentCheck(client, submissionId) {
  await client.query('INSERT INTO hr_document_checks(submission_id) VALUES($1) ON CONFLICT (submission_id) DO NOTHING', [submissionId]);
}

function documentKey() {
  const key = Buffer.from(process.env.HR_DOCUMENT_ENCRYPTION_KEY || '', 'base64');
  return key.length === 32 ? key : null;
}

async function claimNext(db) {
  const { rows } = await db.query(`UPDATE hr_document_checks SET status='running', attempts=attempts+1, updated_at=NOW()
    WHERE submission_id = (
      SELECT submission_id FROM hr_document_checks
      WHERE (status='pending' OR (status='running' AND updated_at < NOW() - INTERVAL '${STALE_RUNNING}')) AND attempts < $1
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING submission_id, attempts`, [MAX_ATTEMPTS]);
  return rows[0] || null;
}

async function loadSubmission(db, submissionId) {
  const { rows } = await db.query(`SELECT s.id, s.requirement_id, d.type_key, d.worker_id, w.name AS worker_name,
      w.resume_profile->>'birthDate' AS birth_date, f.content_type, f.sha256, f.iv, f.auth_tag, f.encrypted_data
    FROM hr_document_submissions s JOIN hr_document_files f ON f.submission_id=s.id
    JOIN hr_worker_documents d ON d.id=s.requirement_id JOIN hr_workers w ON w.id=d.worker_id
    WHERE s.id=$1`, [submissionId]);
  return rows[0] || null;
}

// 同一個檔案（sha256 相同）先前的上傳
async function loadDuplicates(db, row) {
  const { rows } = await db.query(`SELECT d.type_key, d.worker_id=$2 AS same_worker, s.requirement_id=$3 AS same_requirement, r.decision
    FROM hr_document_files f JOIN hr_document_submissions s ON s.id=f.submission_id JOIN hr_worker_documents d ON d.id=s.requirement_id
    LEFT JOIN LATERAL (SELECT decision FROM hr_document_reviews WHERE submission_id=s.id ORDER BY id DESC LIMIT 1) r ON TRUE
    WHERE f.sha256=$1 AND s.id < $4 ORDER BY s.id`, [row.sha256, row.worker_id, row.requirement_id, row.id]);
  return rows.map(r => ({ typeKey: r.type_key, sameWorker: r.same_worker, sameRequirement: r.same_requirement, decision: r.decision || null }));
}

// 目前生效的「護照到期日」：工作者層單一事實來源為準，工作者層沒列才看案件層舊值。
async function currentStepDate(db, workerId, stepKey) {
  const { rows } = await db.query(`SELECT to_char(completed_on,'YYYY-MM-DD') AS completed_on FROM (
      SELECT completed_on, 0 AS rank, updated_at FROM hr_worker_progress_steps WHERE worker_id=$1 AND step_key=$2
      UNION ALL
      SELECT a.completed_on, 1 AS rank, a.updated_at FROM hr_application_steps a JOIN hr_cases c ON c.id=a.case_id
        WHERE c.worker_id=$1 AND a.step_key=$2
          AND NOT EXISTS (SELECT 1 FROM hr_worker_progress_steps w WHERE w.worker_id=$1 AND w.step_key=$2)
    ) s ORDER BY rank, updated_at DESC LIMIT 1`, [workerId, stepKey]);
  return rows[0]?.completed_on || null;
}

// 回傳 { stepKey, date, result: 'filled'|'same'|'mismatch', existing? }；不該自動填時回傳 null
export async function autofillPassportExpiry(db, { typeKey, workerId, extracted }) {
  if (!AUTOFILL_TYPES.has(typeKey) || extracted?.expirySource !== 'mrz' || !extracted.expiryDate) return null;
  const date = extracted.expiryDate;
  const existing = await currentStepDate(db, workerId, AUTOFILL_STEP);
  if (existing) return { stepKey: AUTOFILL_STEP, date, result: existing === date ? 'same' : 'mismatch', existing };
  // 只在還沒有日期時寫入：就算剛好有人同時手動填，也不會被蓋掉；
  // 手動更正撤銷過（corrected_at 墓碑）的也不復活。
  const { rowCount } = await db.query(`INSERT INTO hr_worker_progress_steps(worker_id,step_key,completed_on,updated_by,source,updated_at)
    VALUES($1,$2,$3,$4,'document_precheck',NOW())
    ON CONFLICT(worker_id,step_key) DO UPDATE SET completed_on=EXCLUDED.completed_on,updated_by=EXCLUDED.updated_by,source=EXCLUDED.source,updated_at=NOW()
    WHERE hr_worker_progress_steps.completed_on IS NULL AND hr_worker_progress_steps.corrected_at IS NULL`, [workerId, AUTOFILL_STEP, date, AUTOFILL_ACTOR]);
  if (!rowCount) {
    const now = await currentStepDate(db, workerId, AUTOFILL_STEP);
    return { stepKey: AUTOFILL_STEP, date, result: now === date ? 'same' : 'mismatch', existing: now };
  }
  await db.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
    SELECT id,$2,'更新申請程序',$3 FROM hr_cases WHERE worker_id=$1 AND status<>'closed'`, [workerId, AUTOFILL_ACTOR, `護照到期日 · ${date}`]);
  return { stepKey: AUTOFILL_STEP, date, result: 'filled' };
}

// 這位工作者新護照最近一次讀出的號碼（遮蔽後，只留後 3 碼）
async function latestPassportNumber(db, workerId) {
  const { rows } = await db.query(`SELECT c.extracted->>'documentNumberMasked' AS masked FROM hr_document_checks c
    JOIN hr_document_submissions s ON s.id=c.submission_id JOIN hr_worker_documents d ON d.id=s.requirement_id
    WHERE d.worker_id=$1 AND d.type_key='passport_new' AND c.extracted ? 'documentNumberMasked'
    ORDER BY s.id DESC LIMIT 1`, [workerId]);
  return rows[0]?.masked || null;
}

// 跨文件比對（需要讀其他資料，所以不放在純函式裡）：
// - E-registration／DMW Info Sheet 上登記的護照 vs. 新護照號碼與進度上的「護照到期日」→ DMW 線上資料可能還是舊護照
// - 簽證上的護照號碼 vs. 新護照號碼 → 可能是用舊護照申請
// 回傳要加進 findings 的提示；比對不到（還沒有新護照資料）就不提示。
export async function crossCheckDocument(db, { typeKey, workerId, extracted = {} }) {
  const out = [];
  if (SHEET_TYPES.has(typeKey) && (extracted.passportNumberMasked || extracted.passportExpiry)) {
    const [passportNumber, recordedDate] = await Promise.all([latestPassportNumber(db, workerId), currentStepDate(db, workerId, AUTOFILL_STEP)]);
    const numberDiffers = passportNumber && extracted.passportNumberMasked && passportNumber !== extracted.passportNumberMasked;
    const dateDiffers = recordedDate && extracted.passportExpiry && recordedDate !== extracted.passportExpiry;
    if (numberDiffers || dateDiffers) {
      out.push({ code: 'sheet_passport_mismatch', level: 'warn', data: {
        sheetNumber: extracted.passportNumberMasked || null, sheetDate: extracted.passportExpiry || null,
        passportNumber: passportNumber || null, recordedDate: recordedDate || null,
      } });
    }
  }
  if (typeKey === 'visa' && extracted.passportNumberMasked) {
    const passportNumber = await latestPassportNumber(db, workerId);
    if (passportNumber) {
      out.push(passportNumber === extracted.passportNumberMasked
        ? { code: 'visa_passport_match', level: 'pass' }
        : { code: 'visa_passport_mismatch', level: 'warn', data: { visaNumber: extracted.passportNumberMasked, passportNumber } });
    }
  }
  return out;
}

// 處理一筆。ocr 可注入（測試用）。回傳 'done'｜'retry'｜'failed'｜'missing'
export async function runDocumentCheck(db, { submissionId, attempts }, { ocr, today = taipeiToday() } = {}) {
  const row = await loadSubmission(db, submissionId);
  if (!row) { await db.query('DELETE FROM hr_document_checks WHERE submission_id=$1', [submissionId]); return 'missing'; }
  const key = documentKey();
  let result;
  if (!key) result = { ok: false, code: 'no_key' };
  else {
    const decipher = createDecipheriv('aes-256-gcm', key, row.iv);
    decipher.setAuthTag(row.auth_tag);
    const plain = Buffer.concat([decipher.update(row.encrypted_data), decipher.final()]);
    const run = ocr || (await import('./hr-document-ocr.js')).ocrDocument;
    result = await run(plain, row.content_type, { typeKey: row.type_key });
  }
  // PDF 解析器忙碌（履歷匯入正在用）→ 放回佇列稍後再跑，不算失敗次數
  if (!result.ok && result.code === 'busy') {
    await db.query("UPDATE hr_document_checks SET status='pending', attempts=GREATEST(attempts-1,0), updated_at=NOW() WHERE submission_id=$1", [submissionId]);
    return 'retry';
  }
  if (!result.ok && ['timeout', 'ocr_failed'].includes(result.code) && attempts < MAX_ATTEMPTS) {
    await db.query("UPDATE hr_document_checks SET status='pending', updated_at=NOW() WHERE submission_id=$1", [submissionId]);
    return 'retry';
  }
  const duplicates = await loadDuplicates(db, row);
  const check = precheckDocument({ typeKey: row.type_key, ocr: result, worker: { name: row.worker_name, birthDate: row.birth_date }, duplicates, today });
  // 自動填入的前提：MRZ 上的姓名與這位工作者相符、生日沒有不符（避免把別人的護照日期填進來）
  const codes = new Set(check.findings.map(f => f.code));
  const samePerson = codes.has('name_match') && !codes.has('birth_date_mismatch');
  let autofill = null;
  try { if (samePerson) autofill = await autofillPassportExpiry(db, { typeKey: row.type_key, workerId: row.worker_id, extracted: check.extracted }); }
  catch (error) { console.error('hr_document_check_autofill_failed', error?.code || error?.name || 'Error'); }
  if (autofill?.result === 'mismatch') check.findings.push({ code: 'passport_expiry_mismatch', level: 'warn', data: { documentDate: autofill.date, recordedDate: autofill.existing } });
  if (autofill?.result === 'filled') check.findings.push({ code: 'passport_expiry_filled', level: 'info', data: { date: autofill.date } });
  try { if (result.ok) check.findings.push(...await crossCheckDocument(db, { typeKey: row.type_key, workerId: row.worker_id, extracted: check.extracted })); }
  catch (error) { console.error('hr_document_check_cross_failed', error?.code || error?.name || 'Error'); }
  // PSA 出生證明有 Late Registration → 補登證明改為適用，並重算該工作者的案件階段
  try {
    if (result.ok && check.extracted.lateRegistration && await markLateBirthRegistration(db, row.worker_id)) {
      const { refreshWorkerCases } = await import('./hr-case-stage.js');
      await refreshWorkerCases(async (sql, params) => (await db.query(sql, params)).rows, row.worker_id);
    }
  } catch (error) { console.error('hr_document_check_late_birth_failed', error?.code || error?.name || 'Error'); }
  await db.query(`UPDATE hr_document_checks SET status=$2, level=$3, findings=$4::jsonb, extracted=$5::jsonb, autofill=$6::jsonb,
      version=$7, ocr_ms=$8, updated_at=NOW() WHERE submission_id=$1`,
  [submissionId, result.ok ? 'done' : 'failed', precheckLevel(check.findings), JSON.stringify(check.findings), JSON.stringify(check.extracted),
    autofill ? JSON.stringify(autofill) : null, PRECHECK_VERSION, Number.isFinite(result.ms) ? result.ms : null]);
  return result.ok ? 'done' : 'failed';
}

// 一直處理到佇列空了（或遇到要稍後再試的）為止
export async function processDocumentChecks(db = pool, options = {}) {
  await ensureDocumentCheckSchema(db);
  let processed = 0;
  for (;;) {
    const job = await claimNext(db);
    if (!job) break;
    let outcome;
    try { outcome = await runDocumentCheck(db, { submissionId: job.submission_id, attempts: job.attempts }, options); }
    catch (error) {
      console.error('hr_document_check_failed', error?.code || error?.name || 'Error');
      await db.query(`UPDATE hr_document_checks SET status=CASE WHEN attempts >= $2 THEN 'failed' ELSE 'pending' END, updated_at=NOW()
        WHERE submission_id=$1`, [job.submission_id, MAX_ATTEMPTS]).catch(() => {});
      outcome = 'retry';
    }
    processed += 1;
    if (outcome === 'retry') break; // 稍後的排程再試，避免一直重試同一筆
  }
  return processed;
}

// 上線前就已上傳、還在「待審核」的文件：各補登最新一版（已登記過的略過）。每次啟動跑一次。
export async function enqueuePendingReviewBacklog(db = pool) {
  await ensureDocumentCheckSchema(db);
  const { rowCount } = await db.query(`INSERT INTO hr_document_checks(submission_id)
    SELECT DISTINCT ON (s.requirement_id) s.id FROM hr_document_submissions s
    JOIN hr_worker_documents d ON d.id=s.requirement_id JOIN hr_document_files f ON f.submission_id=s.id
    WHERE d.status='submitted' ORDER BY s.requirement_id, s.version_number DESC
    ON CONFLICT (submission_id) DO NOTHING`);
  return rowCount;
}

// 背景工作：啟動後 30 秒先掃一次，之後每 5 分鐘補掃；上傳時用 kickDocumentChecks() 立刻開始處理。
export function startDocumentCheckJob({ intervalMs = 5 * 60 * 1000, firstDelayMs = 30 * 1000 } = {}) {
  if (globalThis.__hrDocumentCheckJob) return;
  const state = { running: false, again: false, backlogDone: false };
  const run = async () => {
    if (state.running) { state.again = true; return; }
    state.running = true;
    try {
      if (!state.backlogDone) {
        const added = await enqueuePendingReviewBacklog();
        state.backlogDone = true;
        if (added) console.info('hr_document_check_backlog', added);
      }
      let processed = 0;
      do { state.again = false; processed += await processDocumentChecks(); } while (state.again);
      // 上傳 kick 頻繁觸發，沒處理到文件就不留紀錄，避免洗版；有處理才記。
      if (processed) await recordJobOutcome('document-checks', { ok: true, sent: processed, detail: JSON.stringify({ processed }) });
    } catch (error) {
      console.error('hr_document_check_job_failed', error?.code || error?.message || 'error');
      await recordJobOutcome('document-checks', { ok: false, errorCode: error?.code || error?.name || 'Error' });
    }
    finally { state.running = false; }
  };
  globalThis.__hrDocumentCheckJob = { kick: run, first: setTimeout(run, firstDelayMs), repeat: setInterval(run, intervalMs) };
  globalThis.__hrDocumentCheckJob.first.unref?.();
  globalThis.__hrDocumentCheckJob.repeat.unref?.();
}

// 上傳 API 呼叫：背景工作有啟動就立刻處理（不等待結果）；沒啟動（HR_DOCUMENT_PRECHECK=off）就什麼都不做
export function kickDocumentChecks() {
  const job = globalThis.__hrDocumentCheckJob;
  if (job) setImmediate(() => { job.kick(); });
}

// 讀出多份文件的預檢結果（給審核畫面／工作者畫面）。回傳 Map(submissionId → 結果)
export async function loadDocumentChecks(db, submissionIds) {
  const ids = [...new Set(submissionIds.map(Number).filter(Number.isSafeInteger))];
  if (!ids.length) return new Map();
  await ensureDocumentCheckSchema(db);
  const { rows } = await db.query(`SELECT submission_id, status, level, findings, extracted, autofill, updated_at
    FROM hr_document_checks WHERE submission_id = ANY($1::bigint[])`, [ids]);
  return new Map(rows.map(r => [Number(r.submission_id), publicCheck(r)]));
}

export function publicCheck(row) {
  if (!row) return null;
  return { status: row.status, level: row.level || null, findings: row.findings || [], extracted: row.extracted || {}, autofill: row.autofill || null };
}

// 依角色決定看得到什麼：管理者、工作者所屬的菲律賓仲介 → 完整提示；工作者本人 → 只看自己能處理的；其他角色 → 不顯示
export function precheckAudience(principal, workerAgencyId) {
  if (!principal) return null;
  if (principal.role === 'admin') return 'reviewer';
  if (principal.role === 'agency' && workerAgencyId != null && Number(principal.agency_id) === Number(workerAgencyId)) return 'reviewer';
  if (principal.role === 'worker') return 'worker';
  return null;
}

// 把預檢結果掛到 API 回傳的 submissions（precheck 欄位）與 requirements（最新一版的 precheck_level／precheck_status）。
// workerAgencyOf(item)：回傳該筆所屬工作者的仲介編號。讀取失敗時原樣回傳，不影響頁面。
export async function attachDocumentChecks(db, { principal, submissions = [], requirements = [], workerAgencyOf = item => item.worker_agency_id }) {
  const ids = [...submissions.map(s => s.id), ...requirements.map(r => r.latest_submission_id).filter(Boolean)];
  if (!principal || !['admin', 'agency', 'worker'].includes(principal.role) || !ids.length) return { submissions, requirements };
  let checks;
  try { checks = await loadDocumentChecks(db, ids); }
  catch (error) { console.error('hr_document_checks_read_failed', error?.code || error?.name || 'Error'); return { submissions, requirements }; }
  const view = (id, item) => precheckForAudience(checks.get(Number(id)), precheckAudience(principal, workerAgencyOf(item)));
  return {
    submissions: submissions.map(s => ({ ...s, precheck: view(s.id, s) })),
    requirements: requirements.map(r => {
      const check = r.latest_submission_id ? view(r.latest_submission_id, r) : null;
      return { ...r, precheck_status: check?.status || null, precheck_level: check?.level || null };
    }),
  };
}

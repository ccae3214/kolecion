// 個人取證紀錄＝取證的單一事實來源（訓練中心大改第 14 項）。
//
// 以前「這個人取證了」存在五處：證照批次 status、班別取證日、CAV 文件核准、
// 案件必備證照（Caregiving NC2）、訓練狀態 certified，彼此會互相矛盾且狀態退不回去。
// 現在收斂為 hr_tc_certification_records 一份「個人取證紀錄」：
//   - 批次名單（hr_tc_batch_students）與 CAV 文件是「證據來源」，同步進個人紀錄，標記 source；
//   - 訓練狀態 certified、案件必備證照、班別取證日改由個人紀錄推導／投影，並標來源；
//   - 狀態可退：更正（correction）可把紀錄改為 revoked／failed／assessment 等，
//     更正過的紀錄（corrected_at 不為空）不再被證據同步覆寫，避免誤按 issued 退不回去、
//     或更正後又被背景同步推回來。更正本身記操作紀錄（呼叫端負責）。
// 為什麼不直接擴充批次名單表：CAV 核准、手動標記取證、案件必備證照都沒有批次列，
// 名單表以 (batch_id, worker_id) 為主鍵承載不了；個人紀錄以 worker 為主體，
// 批次名單保留為證據層（個人結果／證書編號的輸入面），兩者以 source_key 對應。
//
// 本檔不 import pool：runner 可以是 pool、transaction client（.query 回 {rows}）
// 或回傳 rows 陣列的 run 函式，與 hr-requirements 的小工具同慣例，方便單元測試。
import { matchCaseCertificationName } from './hr-requirements.js';
import { taipeiToday } from './hr-training-auto-status.js';

export const CERT_RECORD_STATUSES = ['pending', 'assessment', 'obtained', 'failed', 'revoked'];
// 批次證據 → 個人紀錄狀態：個人結果「未過」優先於批次已發證（名單內未過者不取證）；
// 通過但批次未發證仍是考照中（證書還沒下來），不提前取證。
export function recordStatusFromBatch(batchStatus, result) {
  if (result === 'failed') return 'failed';
  if (batchStatus === 'issued') return 'obtained';
  if (batchStatus === 'submitted') return 'assessment';
  return 'pending';
}

// 個人紀錄狀態 → 案件必備證照狀態（hr_case_certifications 的四階）。
// pending＝已在辦理流程（訓練中）；failed／revoked＝還沒取得、回到考照／訓練，不假裝已取得。
export function caseStatusFromRecord(status) {
  return { pending: 'training', assessment: 'assessment', obtained: 'obtained', failed: 'assessment', revoked: 'training' }[status] || 'training';
}

// 案件必備證照手動狀態 → 個人紀錄狀態（仲介／管理者在案件頁下拉，是證據來源之一）。
export function recordStatusFromCaseStatus(status) {
  return { not_started: 'pending', training: 'pending', assessment: 'assessment', obtained: 'obtained' }[status] || 'pending';
}

const CASE_RANK = { not_started: 0, training: 1, assessment: 2, obtained: 3 };

// 由個人紀錄推導：是否已取證、來源、案件必備證照應顯示的狀態、班別實際取證日。
// records: [{ status, source, case_certification_name, issued_date, class_id, ... }]
export function deriveCertification(records, { caseCertificationName = '' } = {}) {
  const list = Array.isArray(records) ? records : [];
  const obtained = list.filter(row => row.status === 'obtained');
  const relevant = caseCertificationName
    ? list.filter(row => row.case_certification_name === caseCertificationName)
    : list;
  let caseStatus = null;
  for (const row of relevant) {
    const mapped = caseStatusFromRecord(row.status);
    if (caseStatus === null || CASE_RANK[mapped] > CASE_RANK[caseStatus]) caseStatus = mapped;
  }
  const issuedDates = obtained.map(row => String(row.issued_date || '').slice(0, 10)).filter(Boolean).sort();
  return {
    certified: obtained.length > 0,
    source: obtained[0]?.source || relevant[0]?.source || '',
    caseStatus,
    issuedDate: issuedDates[0] || '',
  };
}

// 案件必備證照的唯讀投影（第二輪第 14 項）：有對應個人紀錄時狀態一律讀個人紀錄，
// 案件列自己的 status 只是物化投影／舊資料 fallback；完全沒有個人紀錄的舊案件
// 才沿用案件列舊值（存量 backfill 已補齊，之後新寫入都先寫個人紀錄）。
export function deriveCaseCertification(records, { caseCertificationName = '', legacyStatus = '' } = {}) {
  const relevant = (Array.isArray(records) ? records : [])
    .filter(row => row.case_certification_name === caseCertificationName);
  if (!relevant.length) {
    return { status: legacyStatus || 'not_started', hasPersonalRecord: false,
      recordStatus: '', source: '', certificateNo: '', issuedDate: '' };
  }
  const derived = deriveCertification(relevant, { caseCertificationName });
  const obtained = relevant.filter(row => row.status === 'obtained');
  const withNo = obtained.find(row => row.certificate_no) || relevant.find(row => row.certificate_no);
  return {
    status: derived.caseStatus || legacyStatus || 'not_started',
    hasPersonalRecord: true,
    recordStatus: obtained.length ? 'obtained' : (relevant[0]?.status || ''),
    source: derived.source || '',
    certificateNo: withNo?.certificate_no || '',
    issuedDate: derived.issuedDate || '',
  };
}

// 實際發證日期：已取得但沒給日期時填「今天」（台北）——記錄當下就是已知最接近
// 實際發證的日子，不再拿班別預計取證日冒充實際日期；未取得不發明日期。
export function actualIssuedDateFor(status, issuedDate, today = taipeiToday()) {
  if (issuedDate) return issuedDate;
  return status === 'obtained' ? today : null;
}

// 批次學員列看不到的個人紀錄：非批次來源（CAV／手動／案件必備證照與其 backfill）
// 沒有批次列；批次來源但學員已不在名單、或批次已刪除（batch_id 被 SET NULL）也一樣
// 在批次明細裡沒有列。這些紀錄若不另外列出，更正／退回入口就是死的（狀態退不回去），
// 所以畫面用這支挑出「批次明細沒有入口」的紀錄，另外給更正入口（沿用同一套 modal／API）。
// batches／batchStudents／enrollments 是訓練中心工作區 GET 的形狀：
// 有名單的批次以名單為準，舊批次無名單視為全班（與批次明細展開的列一致）。
export function certificationRecordsWithoutBatchEntry(records, batches = [], batchStudents = [], enrollments = []) {
  const shown = new Set();
  for (const batch of batches || []) {
    const roster = batch.has_roster
      ? (batchStudents || []).filter(row => Number(row.batch_id) === Number(batch.id))
      : (enrollments || []).filter(row => Number(row.class_id) === Number(batch.class_id));
    for (const row of roster) shown.add(`${Number(batch.id)}:${Number(row.worker_id)}`);
  }
  return (records || []).filter(record => !shown.has(`${Number(record.batch_id)}:${Number(record.worker_id)}`));
}

// 同一張證照的其他來源紀錄（第二輪第 13 項「撤銷單一操作」）：同一位學員、
// 案件證照名稱相同（非空）或證照名稱相同（非空）視為同一張證照的多筆來源
// （batch／cav／case／manual 互相掩蓋的問題）。更正入口用它顯示「還有 N 筆來源撐著」，
// 並提供同證照全部一起退，避免操作者以為退了、實際仍被其他來源撐住 certified。
export function sameCertificationRecords(records, record) {
  if (!record) return [];
  const caseName = String(record.case_certification_name || '').trim();
  const certName = String(record.certification_name || '').trim();
  return (records || []).filter(row => Number(row.worker_id) === Number(record.worker_id)
    && Number(row.id) !== Number(record.id)
    && ((caseName && String(row.case_certification_name || '').trim() === caseName)
      || (certName && String(row.certification_name || '').trim() === certName)));
}
// 還撐著「已取得」的其他來源（obtained）；退掉這一筆後若仍有，狀態不會退。
export function obtainedSupporters(records, record) {
  return sameCertificationRecords(records, record).filter(row => row.status === 'obtained');
}

const rowsOf = result => (Array.isArray(result) ? result : result.rows || []);
const queryOf = runner => (typeof runner === 'function' ? runner : (sql, params) => runner.query(sql, params));

// 寫入／更新一筆個人紀錄（以 source_key 冪等）。
// 更正過的紀錄（corrected_at 不為空）不被證據同步覆寫狀態與證書編號，
// 只補空白欄位；force=true 是更正本身或手動來源寫入，才允許覆寫並清除／設定更正標記由呼叫端決定。
// 證書編號以個人紀錄為準（第二輪第 13／14 項）：個人紀錄已有編號時，批次證據同步
// 不得覆寫回去；只有個人紀錄還沒有編號時才由舊批次列補入。certificateNo=null
// 表示這次不動編號；force 且帶字串（含空字串）是明確輸入／清除，才覆寫。
// issued_date 填實際日期（第 14 項）：第一次變 obtained 時寫入實際發證日，之後
// 證據重同步不移動它；force 帶明確日期、或退回後重新 obtained，才更新。
export async function upsertCertificationRecord(runner, record) {
  const query = queryOf(runner);
  const {
    workerId, centerId = null, classId = null, batchId = null,
    certificationName = '', caseCertificationName, status, certificateNo = '',
    issuedDate = null, source, sourceKey, force = false, today = taipeiToday(),
  } = record;
  if (!workerId || !CERT_RECORD_STATUSES.includes(status) || !sourceKey) return null;
  const caseName = caseCertificationName === undefined
    ? (matchCaseCertificationName(certificationName) || '')
    : caseCertificationName;
  const rows = rowsOf(await query(
    `INSERT INTO hr_tc_certification_records
       (worker_id, center_id, class_id, batch_id, certification_name, case_certification_name,
        status, certificate_no, issued_date, source, source_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,''),COALESCE($9,CASE WHEN $7='obtained' THEN $13::date END),$10,$11)
     ON CONFLICT (source_key) DO UPDATE SET
       center_id = COALESCE(EXCLUDED.center_id, hr_tc_certification_records.center_id),
       class_id = COALESCE(EXCLUDED.class_id, hr_tc_certification_records.class_id),
       batch_id = COALESCE(EXCLUDED.batch_id, hr_tc_certification_records.batch_id),
       certification_name = CASE WHEN EXCLUDED.certification_name <> '' THEN EXCLUDED.certification_name ELSE hr_tc_certification_records.certification_name END,
       case_certification_name = CASE WHEN EXCLUDED.case_certification_name <> '' THEN EXCLUDED.case_certification_name ELSE hr_tc_certification_records.case_certification_name END,
       status = CASE WHEN $12 OR hr_tc_certification_records.corrected_at IS NULL THEN EXCLUDED.status ELSE hr_tc_certification_records.status END,
       certificate_no = CASE WHEN $8::text IS NULL THEN hr_tc_certification_records.certificate_no
         WHEN $12 THEN $8
         WHEN hr_tc_certification_records.certificate_no <> '' THEN hr_tc_certification_records.certificate_no
         WHEN hr_tc_certification_records.corrected_at IS NULL THEN EXCLUDED.certificate_no
         ELSE hr_tc_certification_records.certificate_no END,
       issued_date = CASE WHEN NOT $12 AND hr_tc_certification_records.corrected_at IS NOT NULL
           THEN hr_tc_certification_records.issued_date
         WHEN EXCLUDED.status = 'obtained' AND hr_tc_certification_records.status <> 'obtained'
           AND $9::date IS NOT NULL THEN $9
         WHEN $12 AND $9::date IS NOT NULL THEN $9
         ELSE COALESCE(hr_tc_certification_records.issued_date,
           CASE WHEN EXCLUDED.status = 'obtained' THEN $13::date END) END,
       source = CASE WHEN $12 THEN EXCLUDED.source ELSE hr_tc_certification_records.source END,
       updated_at = NOW()
     RETURNING *`,
    [workerId, centerId, classId, batchId, certificationName, caseName, status,
      certificateNo === null ? null : (certificateNo || ''),
      issuedDate ? String(issuedDate).slice(0, 10) : null,
      source, sourceKey, force === true, today],
  ));
  return rows[0] || null;
}

// 批次證據同步：名單內學員（舊批次無名單＝全班）各一筆個人紀錄；
// 已從名單移除、且未被更正過的批次紀錄標為 revoked（狀態可退，不刪紀錄）。
// 回傳受影響的 workerId 陣列，呼叫端再投影案件證照／重算階段。
export async function syncBatchCertificationRecords(runner, batchId, { today = taipeiToday() } = {}) {
  const query = queryOf(runner);
  const [batch] = rowsOf(await query(
    `SELECT b.id, b.class_id, b.status, b.has_roster, cl.center_id,
            to_char(b.issued_date,'YYYY-MM-DD') AS batch_issued_date,
            cert.name AS certification_name
     FROM hr_tc_batches b JOIN hr_tc_classes cl ON cl.id = b.class_id
     JOIN hr_tc_certifications cert ON cert.id = cl.certification_id WHERE b.id = $1`, [batchId]));
  if (!batch) return [];
  const students = batch.has_roster
    ? rowsOf(await query('SELECT worker_id, result, certificate_no FROM hr_tc_batch_students WHERE batch_id = $1', [batchId]))
    : rowsOf(await query(
      `SELECT e.worker_id, 'pending' AS result, '' AS certificate_no FROM hr_tc_enrollments e WHERE e.class_id = $1`,
      [batch.class_id]));
  const affected = new Set();
  for (const student of students) {
    await upsertCertificationRecord(runner, {
      workerId: student.worker_id, centerId: batch.center_id, classId: batch.class_id, batchId: batch.id,
      certificationName: batch.certification_name,
      status: recordStatusFromBatch(batch.status, student.result),
      // 舊批次列編號只是存量證據：個人紀錄還沒有編號時才補入（upsert 守衛），
      // 新輸入一律直接寫個人紀錄，不再寫批次列（第 14 項消除雙寫）。
      certificateNo: student.certificate_no || '',
      // 實際發證日＝批次實際發證日期（中心填的），沒填用同步當天；不再用班別預計日。
      issuedDate: batch.status === 'issued' && student.result !== 'failed'
        ? (batch.batch_issued_date || today) : null,
      today,
      source: 'batch', sourceKey: `batch:${batch.id}:worker:${student.worker_id}`,
    });
    affected.add(Number(student.worker_id));
  }
  const removed = rowsOf(await query(
    `UPDATE hr_tc_certification_records SET status = 'revoked', updated_at = NOW()
     WHERE batch_id = $1 AND corrected_at IS NULL AND status <> 'revoked'
       AND NOT (worker_id = ANY($2::bigint[]))
     RETURNING worker_id`,
    [batchId, students.map(row => Number(row.worker_id))],
  ));
  for (const row of removed) affected.add(Number(row.worker_id));
  return [...affected];
}

// CAV 文件證據同步：核准＝已取得 Caregiving NC2；退回＝退回 pending（未更正過才退）。
export async function syncCavCertificationRecord(runner, workerId, approved, { today = taipeiToday() } = {}) {
  if (!workerId) return null;
  return upsertCertificationRecord(runner, {
    workerId, certificationName: 'Caregiving NC2', caseCertificationName: 'Caregiving NC2',
    status: approved ? 'obtained' : 'pending',
    // 核准當天即已知實際取證日（文件已核准）；重同步不移動（upsert 守衛）。
    issuedDate: approved ? today : null, today,
    source: 'cav_document', sourceKey: `cav:worker:${workerId}`,
  });
}

// 手動來源（案件頁寫個人紀錄入口／訓練狀態手動標記取證）：force 覆寫，
// 因為這是人當下明確的操作，就是新的事實；來源標記 manual／case_certification。
// certificateNo 未帶（undefined）不動既有編號；帶字串（含空字串）是明確輸入／清除。
// 已取得未帶實際發證日，填今天（upsert 的 actualIssuedDateFor）。
export async function syncManualCertificationRecord(runner, workerId, {
  certificationName = 'Caregiving NC2', status, source = 'manual',
  certificateNo, issuedDate = null, today = taipeiToday(),
} = {}) {
  if (!workerId || !CERT_RECORD_STATUSES.includes(status)) return null;
  return upsertCertificationRecord(runner, {
    workerId, certificationName,
    caseCertificationName: matchCaseCertificationName(certificationName) || '',
    status, source, certificateNo: certificateNo === undefined ? null : certificateNo,
    issuedDate, today,
    sourceKey: `${source}:worker:${workerId}:${certificationName || 'training-status'}`, force: true,
  });
}

// 把個人紀錄投影到未結案案件的必備證照（唯讀投影，第二輪第 14 項）：狀態可往前
// 也可退回，一律以個人紀錄為準——含只有 pending 時也投影（手動標記已取得本身就是
// 一筆 case_certification 個人紀錄，不會被 pending 的批次紀錄拉回去，因為推導取
// 較後狀態）。只投影「有對應個人紀錄」的證照名稱；完全沒有紀錄的舊案件維持舊值
// 不動（存量 backfill 已補齊，這是最後的相容 fallback）。
// updated_by 標 'system:cert-record'，看得出是推導同步不是人手填的。
export async function projectCertificationRecordsToCases(runner, workerId) {
  const query = queryOf(runner);
  if (!workerId) return 0;
  const records = rowsOf(await query(
    `SELECT status, source, case_certification_name, issued_date FROM hr_tc_certification_records
     WHERE worker_id = $1 AND case_certification_name <> ''`, [workerId]));
  if (!records.length) return 0;
  const caseRows = rowsOf(await query(
    `SELECT k.id, k.name, k.status FROM hr_case_certifications k
     JOIN hr_cases c ON c.id = k.case_id WHERE c.worker_id = $1 AND c.status <> 'closed'`, [workerId]));
  let changed = 0;
  for (const row of caseRows) {
    const derived = deriveCertification(records, { caseCertificationName: row.name });
    if (!derived.caseStatus || derived.caseStatus === row.status) continue;
    await query(
      "UPDATE hr_case_certifications SET status = $2, updated_by = 'system:cert-record', updated_at = NOW() WHERE id = $1",
      [row.id, derived.caseStatus]);
    changed += 1;
  }
  return changed;
}

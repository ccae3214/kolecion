// 申請程序單一事實來源（第四輪第 16 項，比照取證單一來源的做法）。
//
// 以前同一份申請程序存兩份：工作者層 hr_worker_progress_steps 與案件層
// hr_application_steps，各寫入口雙寫、各讀取口徑 UNION 取較新者，
// 兩邊漂移時誰對誰錯沒人說得準，工作者端與仲介端看到的還可能不一致。
//
// 現在收斂為單一事實來源＋投影顯示：
//   - 工作者層（hr_worker_progress_steps）是唯一事實來源：還沒建案就能記錄，
//     也是所有寫入入口（案件頁、仲介工作者頁、批次、自動帶入）的共同依據。
//   - 案件層（hr_application_steps）是唯讀投影：由資料庫 trigger 與建案投影
//     從工作者層複製，案件頁顯示的是投影，不再是第二份事實。
//   - 已結案案件的投影凍結為歷史快照，不再跟著工作者層變動；更正已結案案件
//     只改該案件的歷史列，不回寫工作者層（不會影響工作者現在的進度）。
//   - 舊資料 fallback：工作者層完全沒有該步驟列、但案件層有舊值時，讀取口徑
//     沿用案件層舊值（存量 backfill 已補齊，之後新寫入都先寫工作者層）。
//   - 更正／撤銷墓碑：手動把已填日期清空時，工作者層列保留並記 corrected_at，
//     自動帶入（護照 OCR、核准函同步、建案繼承）不得把清掉的日期復活；
//     backfill 有水位只跑一次，刪除的列也不會被啟動遷移補回來。
// 本檔只放純函式與 SQL 片段，不 import pool，前後端與測試都可匯入。

export const STEP_SOURCES = ['worker', 'case_history', 'case_legacy'];

// 由工作者層列與案件層列推導案件頁應顯示的步驟。
// workerStep／caseStep: { started_on, completed_on, note, detail, updated_by,
//   updated_at, source, corrected_at } 或 null；caseStatus: 案件狀態。
export function deriveCaseStep({ workerStep = null, caseStep = null, caseStatus = 'open' } = {}) {
  const pick = (row, stepSource) => ({
    started_on: row?.started_on ?? null,
    completed_on: row?.completed_on ?? null,
    note: row?.note ?? '',
    detail: row?.detail ?? '',
    updated_by: row?.updated_by ?? '',
    updated_at: row?.updated_at ?? null,
    source: row?.source ?? '',
    corrected_at: row?.corrected_at ?? null,
    step_source: stepSource,
  });
  // 已結案：歷史快照為準，工作者現在的進度不回頭改歷史。
  if (caseStatus === 'closed') return pick(caseStep, 'case_history');
  // 進行中案件有工作者層列：工作者層為準（含已清空的更正墓碑，不 fallback 舊投影）。
  if (workerStep) return pick(workerStep, 'worker');
  // 工作者層沒有列：舊資料 fallback，沿用案件層舊值。
  return pick(caseStep, 'case_legacy');
}

// 手動寫入是否構成「更正撤銷」：原本有日期、這次把開始與完成日都清掉。
// 這種寫入要留墓碑（corrected_at），自動帶入才不會復活。
export function isStepRevocation(before, after) {
  const hadDate = Boolean(before?.started_on || before?.completed_on);
  const cleared = !after?.startedOn && !after?.completedOn;
  return hadDate && cleared;
}

// 自動帶入可否填這個步驟：已有日期不覆寫；更正撤銷過（墓碑）不復活。
export function autoFillAllowed(stepRow) {
  if (!stepRow) return true;
  if (stepRow.completed_on) return false;
  return !stepRow.corrected_at;
}

// 案件層投影查詢：進行中案件以工作者層覆蓋投影列（投影還沒同步到的瞬間也正確），
// 已結案讀歷史列，工作者層沒列時沿用案件層舊值。whereClause 作用在外層
// （欄位名與 hr_application_steps 相同，另加 step_source），例如
// ' WHERE case_id IN (...)'。呼叫端負責 whereClause 只能來自既有 scope 邏輯。
export function caseStepsProjectionSql(whereClause = '') {
  return `SELECT * FROM (
    SELECT s.id, s.case_id, s.step_key, s.label,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.started_on ELSE s.started_on END AS started_on,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.completed_on ELSE s.completed_on END AS completed_on,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.note ELSE s.note END AS note,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.detail ELSE s.detail END AS detail,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.updated_by ELSE s.updated_by END AS updated_by,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.updated_at ELSE s.updated_at END AS updated_at,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.source ELSE s.source END AS source,
      CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.corrected_at ELSE s.corrected_at END AS corrected_at,
      CASE WHEN c.status='closed' THEN 'case_history'
           WHEN w.worker_id IS NOT NULL THEN 'worker' ELSE 'case_legacy' END AS step_source
    FROM hr_application_steps s
    JOIN hr_cases c ON c.id=s.case_id
    LEFT JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id AND w.step_key=s.step_key
  ) projected${whereClause} ORDER BY case_id,id`;
}

// 工作者層優先的有效步驟 CTE：工作者層列為準；案件層只補工作者層完全沒有的
// 舊資料（fallback），不再 UNION 取較新者（較新者口徑會讓舊投影在
// 工作者層更正後因時間戳競速而復活）。paramIndex 是 step_key 陣列參數位置；
// extraWorkerWhere／extraCaseWhere 可加範圍條件（引用 w／a、c 別名）。
export function effectiveStepsCteSql(paramIndex = 1, { extraWorkerWhere = '', extraCaseWhere = '' } = {}) {
  return `s AS (
      SELECT w.worker_id, w.step_key, w.started_on, w.completed_on, w.updated_at, 'worker' AS step_source
      FROM hr_worker_progress_steps w WHERE w.step_key = ANY($${paramIndex}::text[])${extraWorkerWhere}
      UNION ALL
      SELECT c.worker_id, a.step_key, a.started_on, a.completed_on, a.updated_at, 'case_legacy' AS step_source
      FROM hr_application_steps a JOIN hr_cases c ON c.id=a.case_id
      WHERE a.step_key = ANY($${paramIndex}::text[])${extraCaseWhere}
        AND NOT EXISTS (SELECT 1 FROM hr_worker_progress_steps w2
          WHERE w2.worker_id=c.worker_id AND w2.step_key=a.step_key)
    ), latest AS (
      SELECT DISTINCT ON (worker_id, step_key) worker_id, step_key, started_on, completed_on, step_source
      FROM s ORDER BY worker_id, step_key, (step_source='worker') DESC, updated_at DESC
    )`;
}

// 案件是否已入境（實際入境有日期）：工作者層為準；工作者層沒列時看案件層舊值；
// 已結案案件另外認自己的歷史列。alias 是 hr_cases 的別名。
export function caseArrivedSql(alias = 'c') {
  return `(EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=${alias}.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
    OR (${alias}.status='closed' AND EXISTS(SELECT 1 FROM hr_application_steps s WHERE s.case_id=${alias}.id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL))
    OR (NOT EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=${alias}.worker_id AND s.step_key='actual_entry')
      AND EXISTS(SELECT 1 FROM hr_application_steps s JOIN hr_cases c2 ON c2.id=s.case_id WHERE c2.worker_id=${alias}.worker_id AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)))`;
}

// 工作者是否已入境（不綁案件）：paramIndex 是 worker_id 參數位置。
export function workerArrivedSql(paramIndex = 1) {
  return `(EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=$${paramIndex} AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)
    OR (NOT EXISTS(SELECT 1 FROM hr_worker_progress_steps s WHERE s.worker_id=$${paramIndex} AND s.step_key='actual_entry')
      AND EXISTS(SELECT 1 FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id WHERE c.worker_id=$${paramIndex} AND s.step_key='actual_entry' AND s.completed_on IS NOT NULL)))`;
}

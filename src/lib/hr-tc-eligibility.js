// 報名資格單一化（第 13 項）：報名名單與訓練安排名單共用同一套資格與中心範圍。
// 資格政策（不收緊既有流程）：所有已建立的工作者皆可報名，缺必要文件只警告、
// 持續顯示待補清單，不擋報名（與原報名行為一致）。
// 中心範圍：工作者若正在其他訓練中心的班別受訓（該班結訓日未過），
// 本中心看不到、也不能改他的訓練安排或把他報名進來；未報名任何班、
// 已在本中心報名、或在其他中心已結訓者，都在本中心範圍內。
import { entryGateClosedSql } from './hr-requirements.js';

// 待補必要文件清單（名稱陣列）；報名名單、訓練安排名單、已報名學員共用。
export const missingDocumentsSql = (workerRef = 'w.id') => `COALESCE((SELECT json_agg(d.name ORDER BY d.id)
  FROM hr_worker_documents d WHERE d.worker_id=${workerRef} AND d.required AND d.applicable AND d.status<>'approved'), '[]'::json)`;

// 初審（entry gate）是否已通過；只作顯示，不作報名門檻。
export const documentsReadySql = (workerRef = 'w.id') => `NOT ${entryGateClosedSql(workerRef)}`;

// 中心範圍條件：centerParam 是 SQL 參數佔位符（例如 '$1'）。
export const centerScopeSql = (centerParam, workerRef = 'w.id') => `NOT EXISTS(
  SELECT 1 FROM hr_tc_enrollments scope_en JOIN hr_tc_classes scope_cl ON scope_cl.id=scope_en.class_id
  WHERE scope_en.worker_id=${workerRef} AND scope_cl.center_id<>${centerParam}
    AND scope_cl.training_end_date >= CURRENT_DATE)`;

// 可報名工作者名單（訓練中心工作區的報名視窗用）：全體工作者、限本中心範圍、附待補清單。
export const eligibleWorkersSql = (centerParam = '$1') => `SELECT w.id, w.name,
    ${missingDocumentsSql('w.id')} AS missing_documents,
    ${documentsReadySql('w.id')} AS documents_ready
  FROM hr_workers w
  WHERE ${centerScopeSql(centerParam, 'w.id')}
  ORDER BY w.name, w.id`;

// 純函式版的中心範圍判斷（前端與測試共用）：enrollments 為
// [{ centerId, endDate }]，today 為 YYYY-MM-DD。
export function workerInCenterScope({ centerId, enrollments = [], today }) {
  return !(enrollments || []).some(item =>
    Number(item.centerId ?? item.center_id) !== Number(centerId)
    && String(item.endDate ?? item.training_end_date ?? '').slice(0, 10) >= today);
}

// 批次報名的輸入整理：相容舊的單一 workerId 與新的 workerIds 陣列；
// 去重、只留正整數。回傳 { workerIds } 或 { error }。
export function enrollmentWorkerIdsOf(body) {
  const raw = Array.isArray(body?.workerIds) ? body.workerIds
    : body?.workerIds !== undefined ? [body.workerIds]
    : body?.workerId !== undefined && body?.workerId !== null && body?.workerId !== '' ? [body.workerId]
    : [];
  const ids = [];
  for (const value of raw) {
    if (!/^\d+$/.test(String(value ?? '')) || Number(value) <= 0) return { error: '請選擇工作者。' };
    if (!ids.includes(Number(value))) ids.push(Number(value));
  }
  if (!ids.length) return { error: '請選擇工作者。' };
  if (ids.length > 200) return { error: '一次最多報名 200 位工作者。' };
  return { workerIds: ids };
}

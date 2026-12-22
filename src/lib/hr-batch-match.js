// 批次指定／批次排面試（第四輪第 15 項）的純函式：輸入驗證與逐筆結果彙總。
// 批次逐筆走既有單筆路徑（同一套權限／名額／撞期檢查），一筆失敗不擋其他筆，
// 結果逐筆回報成功或失敗原因（含面試撞期 409）。

export const BATCH_MATCH_MAX = 50;

const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;

// workerIds / candidateIds 陣列 → 去重後的合法編號；空或超量回 { error }。
export function validateBatchIds(raw, { label = '人選' } = {}) {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).map(Number))].filter(validId);
  if (!ids.length) return { error: `請至少選擇一位${label}。` };
  if (ids.length > BATCH_MATCH_MAX) return { error: `一次最多批次處理 ${BATCH_MATCH_MAX} 位${label}。` };
  return { ids };
}

// 批次排面試 items：[{ candidateId, interviewAt }]，同一位人選只取第一筆。
export function validateBatchInterviews(raw) {
  const seen = new Set();
  const items = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const candidateId = Number(item?.candidateId);
    if (!validId(candidateId) || seen.has(candidateId)) continue;
    seen.add(candidateId);
    items.push({ candidateId, interviewAt: item?.interviewAt });
  }
  if (!items.length) return { error: '請至少選擇一位要安排面試的人選。' };
  if (items.length > BATCH_MATCH_MAX) return { error: `一次最多批次安排 ${BATCH_MATCH_MAX} 場面試。` };
  return { items };
}

// 逐筆結果 → { results, succeeded, failed }；results 保持輸入順序。
export function summarizeBatchResults(results = []) {
  const rows = Array.isArray(results) ? results : [];
  return {
    results: rows,
    succeeded: rows.filter(row => row?.ok).length,
    failed: rows.filter(row => !row?.ok).length,
  };
}

// 單筆 handler 回傳（NextResponse 或 { status, body }）→ 逐筆結果列。
export async function batchResultRow(id, response) {
  let status = Number(response?.status) || 500;
  let body = response?.body;
  if (body === undefined && typeof response?.json === 'function') {
    try { body = await response.clone().json(); } catch { body = {}; }
  }
  const ok = status >= 200 && status < 300;
  return {
    id: Number(id), ok, status,
    ...(ok ? { candidate: body } : { error: body?.error || '處理失敗，請稍後再試。' }),
  };
}

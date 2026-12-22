// 批次文件審核前端共用（第四輪第 10 項）：一次打後端 review-batch，
// 回傳 { done, failedIds }（failedIds 是文件要求 id，呼叫端保留勾選）。
export async function reviewBatchRequest(items, decision, reason = '') {
  const targets = (items || []).filter(item => item?.latest_submission_id);
  if (!targets.length) return { done: 0, failedIds: [] };
  const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'review-batch', submissionIds: targets.map(item => item.latest_submission_id), decision, reason }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || '文件審核失敗');
  const failedSubmissions = new Set((body.results || []).filter(row => !row.ok).map(row => Number(row.submissionId)));
  return {
    done: body.done || 0,
    failedIds: targets.filter(item => failedSubmissions.has(Number(item.latest_submission_id))).map(item => item.id),
  };
}

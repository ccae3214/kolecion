// 全量 payload 拆分（第四輪第 14 項）：歷史類先行分頁、per-view 按需載入。
// 純函式、不 import '@/…'，node:test 可直接測試，前後端共用同一套參數口徑。
//
// 背景：GET /api/hr 以前一次回全部表，submissions 還靜默 LIMIT 200——
// 全域截斷在 JS 依身分過濾之前，畫面看到的版本數與實際總數對不起來，
// 而且某份文件的舊版本會無聲消失。改法：
//  - 主 payload（view 省略或 core）：每份文件要求只帶最新
//    SUBMISSIONS_PER_REQUIREMENT 版（依 requirement 分組取窗，不再全域截斷），
//    requirements 每列帶 submission_count 總數，畫面計數以總數為準；
//    更舊版本用 view=submissions&requirementId=&before= 分頁按需載入。
//  - activity（案件活動歷史）：主 payload 只帶最新 ACTIVITY_CORE_LIMIT 筆，
//    更舊用 view=activity&before= 分頁；非管理員畫面不消費 activity，主 payload 不下。
//  - 已完成待辦：每案件只帶最新 DONE_TASKS_PER_CASE 筆（未完成全帶，
//    pending 計數口徑不變）。
// 權限不變：per-view 查詢沿用 hr-read-scope 的 SQL 範圍，與主 payload
// 的 JS 過濾同口徑；看不到的人查 per-view 也只會拿到空清單。

export const SUBMISSIONS_PER_REQUIREMENT = 2;
export const SUBMISSIONS_PAGE_SIZE = 20;
export const ACTIVITY_CORE_LIMIT = 50;
export const ACTIVITY_PAGE_SIZE = 50;
export const DONE_TASKS_PER_CASE = 20;

const positiveId = value => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const clampLimit = (value, fallback, max) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) return fallback;
  return Math.min(n, max);
};

// 解析 GET /api/hr 的 view 參數。未知 view 一律當主 payload（舊資料／舊前端相容，
// 不因為參數寫錯就整頁白屏）。
export function parseHrView(searchParams) {
  const get = key => (typeof searchParams?.get === 'function' ? searchParams.get(key) : searchParams?.[key]);
  const view = String(get('view') || '');
  if (view === 'activity') {
    return { view, before: positiveId(get('before')), caseId: positiveId(get('caseId')), limit: clampLimit(get('limit'), ACTIVITY_PAGE_SIZE, 100) };
  }
  if (view === 'submissions') {
    return {
      view,
      requirementId: positiveId(get('requirementId')),
      before: positiveId(get('before')),
      limit: clampLimit(get('limit'), SUBMISSIONS_PAGE_SIZE, 50),
    };
  }
  return { view: 'core' };
}

// 分頁回應的 meta：nextBefore 是下一頁的 before 游標（本頁最小 id），
// hasMore 以「本頁是否滿頁」判斷——滿頁才可能還有下一頁，
// 前端按了載入更多拿到空清單就停，不會無限按。
export function pageMeta(rows, limit) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = list.map(row => Number(row?.id)).filter(id => Number.isSafeInteger(id) && id > 0);
  return {
    returned: list.length,
    hasMore: list.length >= limit && ids.length > 0,
    nextBefore: ids.length ? Math.min(...ids) : null,
  };
}

// 把按需載入的舊版本併回既有清單：依 id 去重、依 version_number 由新到舊排序
// （與主 payload 的 submissions 順序一致，history[0] 永遠是最新版）。
export function mergeSubmissions(existing, incoming) {
  const byId = new Map();
  for (const row of [...(existing || []), ...(incoming || [])]) {
    if (row && row.id != null) byId.set(Number(row.id), row);
  }
  return [...byId.values()].sort((a, b) =>
    (Number(b.version_number) || 0) - (Number(a.version_number) || 0)
    || Number(b.id) - Number(a.id));
}

// activity 分頁併回：依 id 去重、由新到舊。
export function mergeActivity(existing, incoming) {
  const byId = new Map();
  for (const row of [...(existing || []), ...(incoming || [])]) {
    if (row && row.id != null) byId.set(Number(row.id), row);
  }
  return [...byId.values()].sort((a, b) => Number(b.id) - Number(a.id));
}

// 某份文件要求還有沒有沒載入的舊版本：總數（submission_count，伺服器計數）
// 大於畫面已載入版數才顯示「載入更舊版本」。舊 payload 沒有 submission_count
// 時退回已載入版數，不誤報。
export function hasOlderSubmissions(requirement, loadedCount) {
  const total = Number(requirement?.submission_count);
  if (!Number.isSafeInteger(total) || total < 0) return false;
  return total > Number(loadedCount || 0);
}

export function olderSubmissionsUrl(requirementId, beforeId) {
  const params = new URLSearchParams({ view: 'submissions', requirementId: String(requirementId) });
  if (beforeId) params.set('before', String(beforeId));
  return `/api/hr?${params.toString()}`;
}

export function activityPageUrl(beforeId, caseId) {
  const params = new URLSearchParams({ view: 'activity' });
  if (beforeId) params.set('before', String(beforeId));
  if (caseId) params.set('caseId', String(caseId));
  return `/api/hr?${params.toString()}`;
}

// ETag 比對：If-None-Match 可能是單一值、逗號清單、弱驗證 W/ 前綴或 *。
export function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const wanted = String(etag).replace(/^W\//, '');
  return String(ifNoneMatch).split(',').some(part => {
    const candidate = part.trim().replace(/^W\//, '');
    return candidate === '*' || candidate === wanted;
  });
}

import { visibleSteps } from './hr-case-flow.js';

// 聊天室案件上下文（第二輪第 15 項）：案件房（hr_chat_rooms.room_type='case'，以 case_id 連到 hr_cases）
// 在房內就能查案件進度與文件狀態，不必離開對話。純函式，只整理形狀，不碰資料庫與權限——
// 權限由聊天 API 沿用 accessibleRoom 把關（看不到這間房的人拿不到上下文，前端也不顯示入口）。

// 文件狀態排序：需要動作的排前面（退件 → 待補 → 審核中 → 已核准），與主 API 文件清單的排序一致。
const DOCUMENT_STATUS_ORDER = { returned: 0, missing: 1, submitted: 2, approved: 3 };
const DOCUMENT_STATUSES = Object.keys(DOCUMENT_STATUS_ORDER);

// DATE 欄位經 pg 回來可能是 Date 或字串；只留 YYYY-MM-DD，顯示不帶時區誤差。
const dateOnly = value => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

// 面板跳轉入口（第三輪第 14 項）：依登入角色決定顯示哪些入口，後端說了算，
// 前端只渲染拿到的 actions。案件抽屜只有管理頁有（管理員）；工作者進度與
// 文件審核是各角色本來就看得到的分頁（工作者／雇主／仲介皆有對應落點）。
// 訓練中心等進不了案件房的角色回空陣列，不顯示入口、也不放寬任何後端權限。
export function caseContextActions(principal = {}) {
  if (principal.role === 'admin') return ['caseDrawer', 'workerProgress', 'documentReview'];
  if (['agency', 'employer', 'worker'].includes(principal.role)) return ['workerProgress', 'documentReview'];
  return [];
}

export function presentCaseContext({ caseRow, steps, documents } = {}) {
  if (!caseRow) return null;
  // 進度沿用 visibleSteps：暫時隱藏的台灣仲介程序在聊天室也不出現，與案件頁一致。
  const progressSteps = visibleSteps(steps).map(step => ({
    key: step.step_key,
    label: step.label || step.step_key,
    startedOn: dateOnly(step.started_on),
    completedOn: dateOnly(step.completed_on),
    done: !!step.completed_on,
  }));
  const nextStep = progressSteps.find(step => !step.done) || null;
  // 文件屬於工作者（hr_worker_documents.worker_id）；不適用的不列，與文件頁一致。
  const items = (documents || [])
    .filter(doc => doc.applicable !== false)
    .map(doc => ({
      name: doc.name || '',
      status: DOCUMENT_STATUSES.includes(doc.status) ? doc.status : 'missing',
      required: doc.required !== false,
      // 退件原因只在退件時有意義；其他狀態不回傳，避免舊原因殘留誤導。
      reviewReason: doc.status === 'returned' ? String(doc.review_reason || '') : '',
    }))
    .sort((a, b) => DOCUMENT_STATUS_ORDER[a.status] - DOCUMENT_STATUS_ORDER[b.status]);
  const summary = { total: items.length, approved: 0, submitted: 0, returned: 0, missing: 0 };
  for (const item of items) summary[item.status] += 1;
  return {
    caseId: caseRow.id != null ? Number(caseRow.id) : null,
    workerId: caseRow.worker_id != null ? Number(caseRow.worker_id) : null,
    caseNumber: caseRow.case_number || '',
    workerName: caseRow.worker_name || '',
    employerName: caseRow.employer_name || '',
    status: caseRow.status || 'open',
    stage: caseRow.stage || '',
    jobType: caseRow.job_type || '',
    expectedStartDate: dateOnly(caseRow.expected_start_date),
    progress: {
      completed: progressSteps.filter(step => step.done).length,
      total: progressSteps.length,
      nextStep: nextStep ? { key: nextStep.key, label: nextStep.label, startedOn: nextStep.startedOn } : null,
      steps: progressSteps,
    },
    documents: { summary, items },
  };
}

// 狀態／階段定義的單一事實來源（第一性審查第 10 項）。
// 過去同一組狀態散在 hr-case-flow、hr-worker-progress、api/hr/route、HrManagement
// 四份複本，階段標籤兩份且不一致，文件標籤 inline 複製多處，CERTIFICATION_STATUSES
// 同名兩義。改狀態值或標籤只改這裡；舊模組 re-export 保持相容，新程式直接 import 這裡。

export const MEDICAL_STATUSES = ['not_scheduled', 'scheduled', 'in_progress', 'passed', 'retest', 'failed'];
export const TRAINING_STATUSES = ['not_scheduled', 'scheduled', 'in_progress', 'completed', 'certified'];

export const STATUS_LABELS = {
  medical: { not_scheduled: '尚未安排', scheduled: '已安排', in_progress: '進行中', passed: '已通過', retest: '需複檢', failed: '未通過' },
  training: { not_scheduled: '尚未安排', scheduled: '已安排', in_progress: '訓練中', completed: '結訓（未取證）', certified: '結訓已取證' },
};

// [value, label] 選項清單，由狀態集合＋標籤衍生，給下拉選單用。
export const MEDICAL_STATUS_OPTIONS = MEDICAL_STATUSES.map(value => [value, STATUS_LABELS.medical[value]]);
export const TRAINING_STATUS_OPTIONS = TRAINING_STATUSES.map(value => [value, STATUS_LABELS.training[value]]);

export const DOCUMENT_STATUS_LABELS = { missing: '待收件', submitted: '待審核', approved: '已合格', returned: '退件待修正' };
export const DOCUMENT_STATUS_OPTIONS = Object.entries(DOCUMENT_STATUS_LABELS);

// 案件階段（hr_cases.stage）：管理端與會員端共用同一份標籤。
export const CASE_STAGES = [['intake', '需求受理'], ['matching', '媒合中'], ['documents', '文件處理'], ['medical_training', '訓練'], ['application', 'OEC 與簽證'], ['hired', '已錄用'], ['arrangement', '抵台體檢與在台文件'], ['completed', '完成']];
export const CASE_STAGE_LABELS = Object.fromEntries(CASE_STAGES);
export const caseStageLabel = value => CASE_STAGE_LABELS[value] || value || '—';

// 同名不同義拆開：仲介機構認證狀態 vs 工作者取證進度。
export const AGENCY_CERTIFICATION_STATUSES = ['pending', 'certified', 'rejected', 'revoked'];
export const WORKER_CERTIFICATION_STATUSES = ['not_started', 'training', 'assessment', 'obtained'];

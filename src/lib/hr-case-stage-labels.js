// 案件階段（hr_cases.stage）的中文名稱；管理端與會員端共用，避免畫面直接顯示 intake 這類代碼。
export const CASE_STAGES = [['intake','需求受理'],['matching','媒合中'],['documents','文件處理'],['medical_training','訓練'],['application','OEC 與簽證'],['hired','已錄用'],['arrangement','抵台體檢與在台文件'],['completed','完成']];

export const caseStageLabel = value => CASE_STAGES.find(([key]) => key === value)?.[1] || value || '—';

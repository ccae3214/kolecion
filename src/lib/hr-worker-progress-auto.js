// 工作者「進度安排」的自動帶入（純函式，不碰資料庫，前後端與 node:test 都能用）。
//
// 規則：只在「沒有手動記錄日期」時，才用系統內已經有的資料帶入；手動儲存過的日期永遠優先。
// 帶入的值不會寫進資料庫，所以來源資料變動（例如文件被核准、報名班別）時，下次開啟頁面就會跟著更新；
// 在畫面上按「儲存」才會變成手動記錄。
//
//   match_date                 ← 這位工作者最早的案件建立日期（配工）
//   passport                   ← 「新護照」文件核准日期
//   personal_documents         ← 全部必要文件核准的日期（取最晚一份的核准日期）
//   training                   ← 報名班別的訓練開始日／最晚結訓日（結訓日已過才帶入完成日）
//   medical_expiry             ← 體檢日 + 3 個月（手填過期日優先，見 applyAutoStep）
//   contract_issue             ← 核准函發文日（需求單發文日／雇主文件核准日期，單一來源同步見 hr-approval-date-sync.js）
import { taipeiToday } from './hr-training-auto-status.js';
import { addMonthsIso, MEDICAL_VALIDITY_MONTHS } from './hr-expiry-reminders.js';

export const AUTO_SOURCE_LABELS = {
  case_created: '依案件建立日期自動帶入',
  passport_approved: '依護照文件核准日期自動帶入',
  documents_approved: '依必要文件全數核准的日期自動帶入',
  training_classes: '依報名班別的訓練日期自動帶入',
  medical_plus_3_months: '依體檢日加 3 個月自動推算',
  approval_letter_date: '依核准函發文日自動帶入',
};

const PASSPORT_DOCUMENT = '新護照';

// 任何可轉成日期的值 → 台灣時間的 YYYY-MM-DD；無法判斷就回傳 ''。
export function toTaipeiDate(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? taipeiToday(date) : '';
}

const earliest = list => list.filter(Boolean).sort()[0] || '';
const latest = list => list.filter(Boolean).sort().at(-1) || '';

// documents: [{ name, required, applicable, status, approved_at }]（approved_at：最近一次核准時間）
// caseCreatedAt: 時間或日期的陣列
// classes: [{ start, end }]（YYYY-MM-DD）
// 回傳 { [stepKey]: { started_on, completed_on, source } }
export function deriveAutoSteps({ documents = [], caseCreatedAt = [], classes = [], today = taipeiToday(), medicalOn = '', approvalDate = '' } = {}) {
  const result = {};

  const matchDate = earliest(caseCreatedAt.map(toTaipeiDate));
  if (matchDate) result.match_date = { started_on: '', completed_on: matchDate, source: 'case_created' };

  const passport = documents.find(doc => doc.name === PASSPORT_DOCUMENT && doc.applicable && doc.status === 'approved');
  const passportDate = toTaipeiDate(passport?.approved_at);
  if (passportDate) result.passport = { started_on: '', completed_on: passportDate, source: 'passport_approved' };

  const required = documents.filter(doc => doc.required && doc.applicable);
  if (required.length > 0 && required.every(doc => doc.status === 'approved')) {
    const date = latest(required.map(doc => toTaipeiDate(doc.approved_at)));
    if (date) result.personal_documents = { started_on: '', completed_on: date, source: 'documents_approved' };
  }

  const starts = classes.map(item => toTaipeiDate(item.start));
  const ends = classes.map(item => toTaipeiDate(item.end));
  if (starts.some(Boolean)) {
    const lastEnd = ends.every(Boolean) ? latest(ends) : '';
    result.training = { started_on: earliest(starts), completed_on: lastEnd && lastEnd < today ? lastEnd : '', source: 'training_classes' };
  }

  const medicalDate = toTaipeiDate(medicalOn);
  if (medicalDate) {
    result.medical_expiry = { started_on: '', completed_on: addMonthsIso(medicalDate, MEDICAL_VALIDITY_MONTHS), source: 'medical_plus_3_months' };
  }

  const approval = toTaipeiDate(approvalDate);
  if (approval) result.contract_issue = { started_on: '', completed_on: approval, source: 'approval_letter_date' };

  return result;
}

// 案件層級步驟（來台程序／進度 modal／案件進度）套同一套自動帶入，
// 與工作者進度頁一致：以前自動帶入只在進度頁生效，來台程序同一步顯示「尚未開始」。
// steps：hr_application_steps 列；cases：{ id, worker_id, created_at }；
// requirements：{ worker_id, name, required, applicable, status }；
// approvedAtByRequirement：Map(requirementId → 核准時間)；
// approvalDateByCase：Map(caseId → 核准函發文日)。
// classesByWorker：Map(workerId → [{ start, end }]) 報名班別日期，案件層 training 步驟自動帶入（第 9 項）。
export function applyAutoToCaseSteps({ steps = [], cases = [], requirements = [], approvedAtByRequirement = new Map(), approvalDateByCase = new Map(), classesByWorker = new Map() } = {}) {
  const caseById = new Map(cases.map(item => [Number(item.id), item]));
  const stepsByCase = new Map();
  for (const step of steps) {
    const key = Number(step.case_id);
    if (!stepsByCase.has(key)) stepsByCase.set(key, []);
    stepsByCase.get(key).push(step);
  }
  const autoByCase = new Map();
  for (const [caseId, caseSteps] of stepsByCase) {
    const caseRow = caseById.get(caseId);
    const workerId = Number(caseRow?.worker_id);
    const medical = caseSteps.find(step => step.step_key === 'medical');
    autoByCase.set(caseId, deriveAutoSteps({
      documents: requirements
        .filter(item => Number(item.worker_id) === workerId)
        .map(item => ({ ...item, approved_at: approvedAtByRequirement.get(Number(item.id)) || null })),
      caseCreatedAt: cases.filter(item => Number(item.worker_id) === workerId).map(item => item.created_at),
      classes: classesByWorker.get(workerId) || [],
      medicalOn: medical?.completed_on || '',
      approvalDate: approvalDateByCase.get(caseId) || '',
    }));
  }
  return steps.map(step => {
    const auto = autoByCase.get(Number(step.case_id))?.[step.step_key];
    const normalized = {
      ...step,
      started_on: step.started_on ? toTaipeiDate(step.started_on) : step.started_on,
      completed_on: step.completed_on ? toTaipeiDate(step.completed_on) : step.completed_on,
    };
    return applyAutoStep(normalized, auto);
  });
}

// 把自動帶入的值套到一個進度項目上：已有手動日期就維持原樣，否則補上自動帶入的日期。
export function applyAutoStep(step, auto) {
  // 更正撤銷過（corrected_at 墓碑）的步驟不自動帶入復活。
  if (!auto || step.started_on || step.completed_on || step.corrected_at) return { ...step, auto_source: null };
  return { ...step, started_on: auto.started_on || '', completed_on: auto.completed_on || '', auto_source: auto.source };
}

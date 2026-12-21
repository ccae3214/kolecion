// 表單複製預填（第三輪第 15 項）：需求單複製上一張、開班預選與結訓日推算。
// 純函式，不碰 React／資料庫，node:test 可直接測試。
// 原則：只帶「條件」欄位，不帶案件欄位（人選、狀態、訂金、派工、負責業務），
// 也不帶會過期的日期（預計到職、核准函發文日）；帶入後送出前都可修改。
import { EMPTY_CARE_RECIPIENT, cleanCareRecipient } from './hr-employer-profile.js';

// 這位雇主最近一張需求單（依建立時間、再依編號）。orders 是畫面已依權限範圍
// 過濾過的清單，這裡只在其中挑同雇主的，不擴大可見範圍。
export function latestEmployerOrder(orders, employerId) {
  if (!Array.isArray(orders) || !employerId) return null;
  const own = orders.filter(order => Number(order?.employer_id) === Number(employerId));
  if (!own.length) return null;
  return [...own].sort((a, b) => {
    const time = String(b.created_at || '').localeCompare(String(a.created_at || ''));
    return time || Number(b.id || 0) - Number(a.id || 0);
  })[0];
}

// 上一張需求單 → 建立需求單表單的預填值。只回傳要覆寫的欄位，
// 呼叫端用 patch 合併（指定業務等目前表單的選擇不動）。
export function orderFormCopyPatch(order) {
  if (!order) return null;
  const text = value => (value == null ? '' : String(value));
  return {
    jobType: text(order.job_type) || '家庭看護',
    headcount: order.headcount != null ? String(order.headcount) : '1',
    description: text(order.description),
    monthlySalary: order.monthly_salary ? String(order.monthly_salary) : '',
    workMonths: order.work_months != null ? String(order.work_months) : '',
    workDays: order.work_days != null ? String(order.work_days) : '',
    // 被照顧人走共用清理：舊格式（newborn／shareRoom 布林）一併正規化成新格式。
    careRecipient: { ...EMPTY_CARE_RECIPIENT, ...cleanCareRecipient(order.care_recipient) },
    // 日期不複製：預計到職多半已過期、發文日是上一張核准函的，複製會誤導到期提醒。
    expectedStartDate: '',
    issueDate: '',
  };
}

// ---- 開班預填 ----

const isoDay = value => {
  const text = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
};
const dayMs = 86400000;
const toUtc = text => Date.parse(`${text}T00:00:00Z`);

// 上一班（同課程優先，否則最近一班）的訓練天數（結束－開始）；算不出來回 null。
export function previousClassDurationDays(classes, courseId) {
  if (!Array.isArray(classes) || !classes.length) return null;
  const sorted = [...classes].sort((a, b) => isoDay(b.training_start_date).localeCompare(isoDay(a.training_start_date)) || Number(b.id || 0) - Number(a.id || 0));
  const previous = sorted.find(item => courseId && Number(item.course_id) === Number(courseId)) || sorted[0];
  const start = isoDay(previous?.training_start_date);
  const end = isoDay(previous?.training_end_date);
  if (!start || !end) return null;
  const days = Math.round((toUtc(end) - toUtc(start)) / dayMs);
  return days >= 0 ? days : null;
}

// 結訓日推算：開始日 + 上一班天數。任一輸入不合法回空字串（不亂填）。
export function derivedTrainingEndDate(startDate, durationDays) {
  const start = isoDay(startDate);
  if (!start || !Number.isInteger(durationDays) || durationDays < 0) return '';
  return new Date(toUtc(start) + durationDays * dayMs).toISOString().slice(0, 10);
}

// 新增班別的預填：課程只有一門就預選；多門時預選上一班的課程，
// 老師／招生人數／考證地點沿用上一班（老師須仍持有該課程證照才帶）。
// 班別名稱與日期不帶（每班不同），結訓日由 derivedTrainingEndDate 在選開始日時推算。
export function newClassPrefill({ courses = [], classes = [], teacherIdsForCourse = () => [] } = {}) {
  const active = courses.filter(course => course.active);
  const sorted = [...classes].sort((a, b) => isoDay(b.training_start_date).localeCompare(isoDay(a.training_start_date)) || Number(b.id || 0) - Number(a.id || 0));
  const previous = sorted[0] || null;
  const courseId = active.length === 1
    ? active[0].id
    : previous && active.some(course => Number(course.id) === Number(previous.course_id)) ? previous.course_id : '';
  const sameCourse = courseId ? sorted.find(item => Number(item.course_id) === Number(courseId)) : previous;
  const teacherId = sameCourse?.teacher_id && teacherIdsForCourse(courseId).some(id => Number(id) === Number(sameCourse.teacher_id))
    ? sameCourse.teacher_id : '';
  return {
    courseId: courseId ?? '',
    teacherId,
    capacity: sameCourse?.capacity ?? '',
    examLocation: sameCourse?.exam_location || '',
  };
}

// 證照批次辦理人數預填：該班目前報名人數（系統知道，不必手填）。
export function batchStudentCount(enrollments, classId) {
  if (!Array.isArray(enrollments) || !classId) return '';
  return String(enrollments.filter(row => Number(row.class_id) === Number(classId)).length);
}

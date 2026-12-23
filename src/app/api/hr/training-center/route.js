import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { trainingCenterIdOf } from '@/lib/hr-training-center-scope';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { recordAdminAction } from '@/lib/hr-audit';
import { recordTrainingCenterAction } from '@/lib/hr-tc-audit';
import { notifyWorkerEnrolled, notifyTuitionPaid, notifyClassDatesChanged, notifyEnrollmentCancelled, notifyBatchIssued, notifyTcBatchIssuedToStudents, notifyCompletionCertificateIssued, notifyTcEnrollmentRequestDecided, notifyTcAgencyAlert } from '@/lib/hr-member-notices';
import { eligibleWorkersSql, missingDocumentsSql, centerScopeSql, enrollmentWorkerIdsOf } from '@/lib/hr-tc-eligibility';
import { teacherAssignmentCheck } from '@/lib/hr-tc-teacher-cert';
import { taipeiToday, deriveTrainingStatus, TRAINING_STATUS_RANK, learningEvidence } from '@/lib/hr-training-auto-status';
import { TRAINING_EVIDENCE_SQL } from '@/lib/hr-training-evidence';
import { CERT_RECORD_STATUSES, syncBatchCertificationRecords, projectCertificationRecordsToCases, obtainedSupporters } from '@/lib/hr-certification-record';
import { refreshWorkerCases } from '@/lib/hr-case-stage';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { orderTrainingCenters } from '@/lib/hr-training-center-order';
import { paymentFieldsOf, isPaid, isPartiallyPaid, normalizePaymentInstructions } from '@/lib/hr-tc-payment';
import { nudgeCooldown, bulkPaymentItemsOf, batchResultsOf, daysBetweenDates } from '@/lib/hr-tc-followup';
import { ensureStudentConsentSchema } from '@/lib/hr-student-consent-store';
import { NUDGE_KINDS, notifyTcNudge } from '@/lib/hr-tc-nudge';
import { taipeiDate } from '@/lib/hr-learning-streak';
import { DEFAULT_COURSES, importDefaultCourse } from '@/lib/hr-tc-default-courses';
import { validateAttendanceRecords, validateAttendanceDecisions, attendanceDateInRange, certificateEligibility, completionCertificateNo, formatClassDays, ATTENDANCE_STATUS_ZH } from '@/lib/hr-tc-attendance';
import { FORM_CODE as CONSENT_FORM_CODE, FORM_VERSION as CONSENT_FORM_VERSION } from '@/lib/hr-student-consent';
import { readDeadlineChains } from '@/lib/hr-tc-deadline-chain-store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 系統管理者的「訓練中心工作區」API：管理各訓練中心的老師證照、課程、班別日期與證照批次。

const clean = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const dateOf = value => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? undefined : value;
};
const CURRENCIES = new Set(['PHP', 'TWD', 'USD']);
// 金額：空白＝未填（null）；0 以上、最多兩位小數；格式不對回傳 undefined。
const moneyOf = (value, max = 100000000) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : undefined;
};
const intOf = (value, max = 100000) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined;
};
const BATCH_STATUSES = new Set(['preparing', 'submitted', 'issued']);
const BATCH_STATUS_NAMES = { preparing: '準備中', submitted: '已送件', issued: '已發證' };

class Refuse extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
const fail = (message, status = 400) => NextResponse.json({ error: message }, { status });

// 系統管理者可管理所有訓練中心；訓練中心會員只能管理自己所屬的中心（self=true，centerId 固定為所屬中心；成員與中心共用同一份資料）。
async function accessContext() {
  const session = await auth();
  if (!session?.user) return { error: fail('Authentication required', 401) };
  const principal = await getHrPrincipal(session);
  if (principal?.role === 'admin') return { session, principal, self: false };
  if (principal?.role === 'training_center' && trainingCenterIdOf(principal)) return { session, principal, self: true, centerId: trainingCenterIdOf(principal) };
  return { error: fail('僅系統管理者或訓練中心會員可使用訓練中心工作區。', 403) };
}
const scope = (ctx, centerId) => {
  if (ctx.self && Number(centerId) !== Number(ctx.centerId)) throw new Refuse('沒有權限操作其他訓練中心的資料。', 403);
};

// 可報名的工作者（第 13 項，與訓練安排名單同一套資格與中心範圍，見 hr-tc-eligibility）：
// 不限制文件是否備齊，只要有建立工作者資料即可報名；缺文件持續顯示待補清單、不擋報名。
// 正在其他中心班別受訓者不在本中心範圍內。

// 工作者必須報名了該單元所屬課程的班別，才算這個課程的學員（取消報名後就不再顯示學習紀錄）。
const enrolledInCourseSql = alias => `EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=${alias}.worker_id AND cl.course_id=u.course_id)`;

const one = async (sql, params) => (await query(sql, params))[0] || null;
// 讀取降級：單一區塊查詢失敗（舊 schema 缺欄位／缺表）只回空陣列並記錄，
// 其餘區塊照常顯示，不要整頁「讀取訓練中心資料失敗」（2026-12-23 事故）。
const safeQuery = (name, promise) => promise.catch(error => {
  console.error('hr_training_center_section_failed', name, error?.code || error?.name || 'Error', error?.message || '');
  return [];
});
// pg 會把 DATE 欄位轉成本機時間的 Date；統一轉回 YYYY-MM-DD 字串，避免時區造成差一天。
const fmtDate = value => value instanceof Date ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` : value;
const withDates = (rows, keys) => rows.map(row => ({ ...row, ...Object.fromEntries(keys.map(key => [key, fmtDate(row[key])])) }));
const requireCenter = async id => {
  if (!validId(id)) throw new Refuse('請先選擇訓練中心。');
  const row = await one("SELECT id, display_name FROM hr_members WHERE id=$1 AND role='training_center' AND training_center_id IS NULL", [id]);
  if (!row) throw new Refuse('找不到這個訓練中心。', 404);
  return row;
};
// 取得屬於該訓練中心的資料列，避免跨中心引用。
const owned = async (table, id, centerId) => {
  if (!validId(id)) return null;
  return one(`SELECT * FROM ${table} WHERE id=$1 AND center_id=$2`, [id, centerId]);
};

export async function GET(request) {
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  try {
    await ensureTrainingCenterSchema();
    await ensureStudentConsentSchema(pool).catch(() => {});
    // 單日點名讀取（第 16 項）：?attendanceClassId=&attendanceDate= 回傳該班該日的出席紀錄，
    // 點名畫面開啟或換日期時用；中心只能讀自己班別（scope 檢查）。
    const params = new URL(request.url).searchParams;
    if (params.get('attendanceClassId')) {
      const cls = await one(`SELECT id, center_id, name,
          to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(training_end_date,'YYYY-MM-DD') AS training_end_date,
          to_char(exam_date,'YYYY-MM-DD') AS exam_date
        FROM hr_tc_classes WHERE id=$1`, [validId(params.get('attendanceClassId')) ? params.get('attendanceClassId') : 0]);
      if (!cls) throw new Refuse('找不到這個班別。', 404);
      scope(ctx, cls.center_id);
      const date = dateOf(params.get('attendanceDate'));
      if (!date) throw new Refuse('點名日期格式不正確。');
      const records = await query(`SELECT worker_id, status, source, confirm_status, recorded_by, confirmed_by, updated_at FROM hr_tc_attendance
        WHERE class_id=$1 AND session_date=$2 ORDER BY worker_id`, [cls.id, date]);
      return NextResponse.json({ class: cls, date, records });
    }
    // payment_instructions：中心填的繳費方式，催繳通知帶入；中心資料列不存在（舊資料）視為未設定。
    const centers = ctx.self
      ? await query(`SELECT m.id, m.display_name, m.email, m.active, COALESCE(tc.payment_instructions,'') AS payment_instructions
          FROM hr_members m LEFT JOIN hr_training_centers tc ON tc.id=m.id
          WHERE m.id=$1 AND m.role='training_center'`, [ctx.centerId])
      : orderTrainingCenters(await query(`SELECT m.id, m.display_name, m.email, m.active, COALESCE(tc.payment_instructions,'') AS payment_instructions
          FROM hr_members m LEFT JOIN hr_training_centers tc ON tc.id=m.id
          WHERE m.role='training_center' AND m.training_center_id IS NULL ORDER BY m.active DESC, m.display_name, m.id`));
    const requested = ctx.self ? ctx.centerId : new URL(request.url).searchParams.get('centerId');
    const center = centers.find(item => String(item.id) === String(requested)) || centers.find(item => item.active) || centers[0] || null;
    if (!center) return NextResponse.json({ centers, center: null });
    const [certifications, teachers, holdings, courses, units, classes, batches, enrollments, students, progress, quizzes, flashcards, activity, batchStudents, completionOverrides, certificationRecords, attendance, enrollmentRequests, attendanceToday, completionCertificates, attendancePending] = await Promise.all([
      safeQuery('certifications', query('SELECT * FROM hr_tc_certifications WHERE center_id=$1 ORDER BY active DESC, name', [center.id])),
      safeQuery('teachers', query('SELECT * FROM hr_tc_teachers WHERE center_id=$1 ORDER BY active DESC, name', [center.id])),
      safeQuery('holdings', query(`SELECT tc.*, c.name AS certification_name FROM hr_tc_teacher_certifications tc
             JOIN hr_tc_teachers t ON t.id=tc.teacher_id JOIN hr_tc_certifications c ON c.id=tc.certification_id
             WHERE t.center_id=$1 ORDER BY c.name`, [center.id])),
      // 課程時數衍生自單元合計（第二輪第 6 項）：不再手填，unit_hours 回傳後覆寫 hours。
      safeQuery('courses', query(`SELECT co.*, c.name AS certification_name,
               NULLIF((SELECT COALESCE(SUM(u.hours),0) FROM hr_tc_course_units u WHERE u.course_id=co.id),0)::int AS unit_hours
             FROM hr_tc_courses co JOIN hr_tc_certifications c ON c.id=co.certification_id
             WHERE co.center_id=$1 ORDER BY co.active DESC, c.name, co.name`, [center.id])),
      safeQuery('units', query('SELECT * FROM hr_tc_course_units WHERE center_id=$1 ORDER BY course_id, position, id', [center.id])),
      // 班別取證日由個人紀錄推導（第 14 項）：derived 是實際發證日，certificate_issue_date 是預計日。
      safeQuery('classes', query(`SELECT cl.*, c.name AS certification_name, co.name AS course_name, t.name AS teacher_name,
               (SELECT to_char(MIN(r.issued_date),'YYYY-MM-DD') FROM hr_tc_certification_records r
                 WHERE r.class_id=cl.id AND r.status='obtained' AND r.issued_date IS NOT NULL) AS derived_certificate_issue_date,
               EXISTS(SELECT 1 FROM hr_tc_certification_records r WHERE r.class_id=cl.id AND r.status='obtained') AS has_personal_certification
             FROM hr_tc_classes cl JOIN hr_tc_certifications c ON c.id=cl.certification_id JOIN hr_tc_courses co ON co.id=cl.course_id
             LEFT JOIN hr_tc_teachers t ON t.id=cl.teacher_id
             WHERE cl.center_id=$1 ORDER BY cl.training_start_date DESC, cl.id DESC`, [center.id])),
      // 辦理人數衍生（第二輪第 6 項）：有名單＝名單人數，無名單＝全班報名人數，不再手填。
      safeQuery('batches', query(`SELECT b.*, cl.name AS class_name,
               CASE WHEN b.has_roster
                 THEN (SELECT COUNT(*)::int FROM hr_tc_batch_students bs WHERE bs.batch_id=b.id)
                 ELSE (SELECT COUNT(*)::int FROM hr_tc_enrollments e WHERE e.class_id=b.class_id)
               END AS derived_student_count
             FROM hr_tc_batches b JOIN hr_tc_classes cl ON cl.id=b.class_id
             WHERE cl.center_id=$1 ORDER BY b.applied_date DESC NULLS LAST, b.id DESC`, [center.id])),
      safeQuery('enrollments', query(`SELECT e.id, e.class_id, e.worker_id, w.name AS worker_name, e.payment_status, e.amount_paid, e.payment_currency,
               to_char(e.paid_date,'YYYY-MM-DD') AS paid_date, e.payment_method, e.payment_note,
               e.payment_reported_at, e.payment_reported_amount, e.payment_reported_method, e.payment_reported_note,
               EXISTS(SELECT 1 FROM hr_worker_consents c WHERE c.worker_id=e.worker_id
                 AND c.form_code='${CONSENT_FORM_CODE}' AND c.form_version='${CONSENT_FORM_VERSION}') AS consent_signed,
               (SELECT m.id FROM hr_members m WHERE m.worker_id=e.worker_id AND m.active=TRUE ORDER BY m.id LIMIT 1) AS worker_member_id,
               COALESCE(n.lagging_count,0)::int AS lagging_nudge_count, n.lagging_last_at,
               COALESCE(n.lagging_delivered,0)::int AS lagging_delivered_count, n.lagging_last_delivered_at,
               COALESCE(n.tuition_count,0)::int AS tuition_nudge_count, n.tuition_last_at,
               COALESCE(n.tuition_delivered,0)::int AS tuition_delivered_count, n.tuition_last_delivered_at,
               COALESCE(n.consent_count,0)::int AS consent_nudge_count, n.consent_last_at,
               COALESCE(n.documents_count,0)::int AS documents_nudge_count, n.documents_last_at,
               (SELECT MAX(c.signed_at) FROM hr_worker_consents c
                 WHERE c.worker_id=e.worker_id AND c.form_code='${CONSENT_FORM_CODE}' AND c.form_version='${CONSENT_FORM_VERSION}') AS consent_signed_at,
               ${missingDocumentsSql('w.id')} AS missing_documents
             FROM hr_tc_enrollments e
             JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id
             LEFT JOIN (SELECT enrollment_id,
                 COUNT(*) FILTER (WHERE kind='lagging') AS lagging_count, MAX(created_at) FILTER (WHERE kind='lagging') AS lagging_last_at,
                 COUNT(*) FILTER (WHERE kind='lagging' AND COALESCE(delivered_count,1) > 0) AS lagging_delivered,
                 MAX(created_at) FILTER (WHERE kind='lagging' AND COALESCE(delivered_count,1) > 0) AS lagging_last_delivered_at,
                 COUNT(*) FILTER (WHERE kind='tuition') AS tuition_count, MAX(created_at) FILTER (WHERE kind='tuition') AS tuition_last_at,
                 COUNT(*) FILTER (WHERE kind='tuition' AND COALESCE(delivered_count,1) > 0) AS tuition_delivered,
                 MAX(created_at) FILTER (WHERE kind='tuition' AND COALESCE(delivered_count,1) > 0) AS tuition_last_delivered_at,
                 COUNT(*) FILTER (WHERE kind='consent') AS consent_count, MAX(created_at) FILTER (WHERE kind='consent') AS consent_last_at,
                 COUNT(*) FILTER (WHERE kind='documents') AS documents_count, MAX(created_at) FILTER (WHERE kind='documents') AS documents_last_at
               FROM hr_tc_nudges GROUP BY enrollment_id) n ON n.enrollment_id=e.id
             WHERE cl.center_id=$1 ORDER BY w.name, e.id`, [center.id])),
      safeQuery('students', query(eligibleWorkersSql('$1'), [center.id])),
      // 學員的學習進度與小測驗成績：只回傳「已報名這門課程班別」的工作者，且單元屬於這個訓練中心。
      safeQuery('progress', query(`SELECT p.worker_id, p.unit_id, p.completed_at FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id
             WHERE u.center_id=$1 AND ${enrolledInCourseSql('p')}`, [center.id])),
      safeQuery('quizzes', query(`SELECT q.worker_id, q.unit_id, COUNT(*)::int AS attempts, MAX(q.percent)::int AS best_percent, BOOL_OR(q.passed) AS passed,
               (ARRAY_AGG(q.percent ORDER BY q.created_at DESC, q.id DESC))[1] AS last_percent,
               (ARRAY_AGG(q.correct ORDER BY q.created_at DESC, q.id DESC))[1] AS last_correct,
               (ARRAY_AGG(q.total ORDER BY q.created_at DESC, q.id DESC))[1] AS last_total,
               MAX(q.created_at) AS last_at
             FROM hr_tc_quiz_results q JOIN hr_tc_course_units u ON u.id=q.unit_id
             WHERE u.center_id=$1 AND ${enrolledInCourseSql('q')}
             GROUP BY q.worker_id, q.unit_id`, [center.id])),
      safeQuery('flashcards', query(`SELECT f.worker_id, COUNT(*) FILTER (WHERE f.status='known')::int AS known,
               COUNT(*) FILTER (WHERE f.next_review_at IS NOT NULL AND f.next_review_at <= NOW())::int AS due,
               MAX(f.updated_at) AS last_at FROM hr_flashcard_progress f
             WHERE EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=f.worker_id AND cl.center_id=$1)
             GROUP BY f.worker_id`, [center.id])),
      safeQuery('activity', query(`SELECT a.worker_id, a.activity_date::text AS d, a.updated_at, a.kind, a.last_unit_id FROM hr_learning_activity a
             WHERE EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=a.worker_id AND cl.center_id=$1)`, [center.id])),
      // 批次學員名單與個人考證結果（第 8 項）；舊批次沒有名單列，has_roster=false 視為全班。
      // 證書編號讀個人紀錄（第 14 項）；批次列舊編號只作存量 fallback 顯示。
      safeQuery('batchStudents', query(`SELECT bs.batch_id, bs.worker_id, bs.result,
               COALESCE(NULLIF(rec.certificate_no,''), bs.certificate_no) AS certificate_no,
               bs.note, w.name AS worker_name
             FROM hr_tc_batch_students bs JOIN hr_tc_batches b ON b.id=bs.batch_id
             LEFT JOIN hr_tc_certification_records rec
               ON rec.batch_id=bs.batch_id AND rec.worker_id=bs.worker_id
             JOIN hr_tc_classes cl ON cl.id=b.class_id JOIN hr_workers w ON w.id=bs.worker_id
             WHERE cl.center_id=$1 ORDER BY w.name, bs.worker_id`, [center.id])),
      // 結訓證據未達標的確認放行紀錄（第 7 項）。
      safeQuery('completionOverrides', query(`SELECT o.enrollment_id, o.note, o.confirmed_by, o.confirmed_at, o.evidence_snapshot FROM hr_tc_completion_overrides o
             JOIN hr_tc_enrollments e ON e.id=o.enrollment_id JOIN hr_tc_classes cl ON cl.id=e.class_id
             WHERE cl.center_id=$1`, [center.id])),
      // 個人取證紀錄（第 14 項單一事實來源）：本中心的紀錄，加上在本中心班別就讀學員的其他來源紀錄（CAV／手動／案件證照），
      // 畫面在批次明細外另列非批次來源紀錄給更正／退回入口。中心只看得到自己學員的；
      // 系統管理者另外看得到「未歸屬任何中心、學員也沒報名任何班別」的紀錄（unassigned），
      // 否則這類 CAV／手動紀錄在任何中心畫面都出現不了、管理員也無從更正。
      safeQuery('certificationRecords', query(`SELECT r.id, r.worker_id, w.name AS worker_name, r.center_id, r.class_id, r.batch_id,
               r.certification_name, r.case_certification_name, r.status, r.certificate_no,
               to_char(r.issued_date,'YYYY-MM-DD') AS issued_date, r.source,
               r.corrected_by, r.correction_note, r.corrected_at, r.updated_at,
               (r.center_id IS NULL AND NOT EXISTS(SELECT 1 FROM hr_tc_enrollments e2
                 WHERE e2.worker_id=r.worker_id)) AS unassigned
             FROM hr_tc_certification_records r JOIN hr_workers w ON w.id=r.worker_id
             WHERE r.center_id=$1 OR EXISTS(SELECT 1 FROM hr_tc_enrollments e
               JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=r.worker_id AND cl.center_id=$1)
               OR ($2::boolean AND r.center_id IS NULL AND NOT EXISTS(SELECT 1 FROM hr_tc_enrollments e3
                 WHERE e3.worker_id=r.worker_id))
             ORDER BY w.name, r.id`, [center.id, !ctx.self])),
      // 出席彙總（第 16 項＋第二輪第 15 項）：每位學員在每個班別的各狀態堂數，只計已確認
      // （自簽 pending／rejected 不計入出席率）；pending 另計給畫面標示待確認。單日明細走 attendanceClassId。
      safeQuery('attendance', query(`SELECT a.class_id, a.worker_id,
               COUNT(*) FILTER (WHERE a.confirm_status='confirmed' AND a.status='present')::int AS present,
               COUNT(*) FILTER (WHERE a.confirm_status='confirmed' AND a.status='absent')::int AS absent,
               COUNT(*) FILTER (WHERE a.confirm_status='confirmed' AND a.status='late')::int AS late,
               COUNT(*) FILTER (WHERE a.confirm_status='confirmed' AND a.status='leave')::int AS leave,
               COUNT(DISTINCT a.session_date) FILTER (WHERE a.confirm_status='confirmed')::int AS days,
               COUNT(*) FILTER (WHERE a.confirm_status='pending')::int AS pending
             FROM hr_tc_attendance a JOIN hr_tc_classes cl ON cl.id=a.class_id
             WHERE cl.center_id=$1 GROUP BY a.class_id, a.worker_id`, [center.id])),
      // 已發的結業證書（第 16 項）：含發證快照，中心可直接下載 PDF。
      // 學員報名／候補意願（第二輪第 9 項）：待處理的給中心核准；意願不是報名，核准才入班。
      safeQuery('enrollmentRequests', query(`SELECT r.id, r.worker_id, w.name AS worker_name, r.class_id, cl.name AS class_name, r.kind, r.status, r.note, r.created_at,
               (SELECT m.id FROM hr_members m WHERE m.worker_id=r.worker_id AND m.active=TRUE ORDER BY m.id LIMIT 1) AS worker_member_id
             FROM hr_tc_enrollment_requests r JOIN hr_tc_classes cl ON cl.id=r.class_id JOIN hr_workers w ON w.id=r.worker_id
             WHERE r.center_id=$1 AND r.status='pending' ORDER BY r.created_at, r.id`, [center.id])),
      // 今日點名狀況（第二輪第 8、15 項）：今天有上課的班別是否已點名（有任一筆已確認紀錄＝已點；
      // 只有自簽待確認時仍算未完成，待確認另列 attendancePending 待辦）。
      safeQuery('attendanceToday', query(`SELECT a.class_id, COUNT(*)::int AS records FROM hr_tc_attendance a
             JOIN hr_tc_classes cl ON cl.id=a.class_id
             WHERE cl.center_id=$1 AND a.session_date=$2::date AND a.confirm_status='confirmed' GROUP BY a.class_id`, [center.id, taipeiToday()])),
      safeQuery('completionCertificates', query(`SELECT id, enrollment_id, class_id, worker_id, certificate_no, batch_certificate_no,
               student_name, course_name, certification_name, class_name, center_name,
               to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
               to_char(training_end_date,'YYYY-MM-DD') AS training_end_date,
               issued_by, issued_at
             FROM hr_tc_completion_certificates WHERE center_id=$1 ORDER BY issued_at DESC, id DESC`, [center.id])),
      // 待確認的學員自簽（第二輪第 15 項）：今天頁待辦與點名面板確認入口共用；只列本中心。
      safeQuery('attendancePending', query(`SELECT a.class_id, cl.name AS class_name, a.worker_id, w.name AS worker_name,
               to_char(a.session_date,'YYYY-MM-DD') AS session_date, a.status, a.created_at
             FROM hr_tc_attendance a JOIN hr_tc_classes cl ON cl.id=a.class_id
             JOIN hr_workers w ON w.id=a.worker_id
             WHERE cl.center_id=$1 AND a.confirm_status='pending'
             ORDER BY a.session_date, cl.name, w.name LIMIT 500`, [center.id])),
    ]);
    // 期限全鏈風險（第二輪第 16 項）：結訓→考證→取證→PDOS→OEC→出發/入境逐筆推算，
    // 只示警不擋流程；缺入境錨點等關鍵日期時 status='unknown' 明說無法判定。
    const deadlineChains = await readDeadlineChains(query, { centerId: center.id, today: taipeiToday() });
    return NextResponse.json({
      centers, center, certifications, teachers, units, enrollments, students, progress, quizzes, flashcards, activity, batchStudents, completionOverrides, certificationRecords, attendance, completionCertificates, enrollmentRequests, attendanceToday, attendancePending, deadlineChains,
      courses: courses.map(course => ({ ...course, hours: course.unit_hours ?? null })),
      holdings: withDates(holdings, ['issued_date', 'expires_date']),
      classes: withDates(classes, ['training_start_date', 'training_end_date', 'exam_date', 'certificate_issue_date']),
      batches: withDates(batches, ['applied_date', 'issued_date']).map(batch => ({ ...batch, student_count: batch.derived_student_count })),
    });
  } catch (error) {
    if (error instanceof Refuse) return fail(error.message, error.status);
    console.error('hr_training_center_read_failed', error?.code || error?.name || 'Error', error?.message || '');
    return fail('讀取訓練中心資料失敗，請稍後再試。', 500);
  }
}

// 各資源的欄位驗證，回傳要寫入的欄位；驗證失敗丟出 Refuse。
async function buildRecord(resource, body, centerId, existing) {
  const name = clean(body.name, 120);
  if (resource === 'certification') {
    if (!name) throw new Refuse('請輸入證照名稱。');
    return { name, description: clean(body.description, 500), active: body.active === false ? false : true };
  }
  if (resource === 'teacher') {
    if (!name) throw new Refuse('請輸入老師姓名。');
    const email = clean(body.email, 254);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refuse('老師 Email 格式不正確。');
    return { name, phone: clean(body.phone, 40), email, active: body.active === false ? false : true };
  }
  if (resource === 'course') {
    if (!name) throw new Refuse('請輸入課程名稱。');
    const certification = await owned('hr_tc_certifications', body.certificationId, centerId);
    if (!certification) throw new Refuse('請選擇這個訓練中心的證照。');
    // active 語意（第二輪第 6 項）：停用＝不能用於新的課程／班別／登記，既有資料不受影響；
    // 編輯既有課程且證照沒換時不回溯擋下。
    if (!certification.active && Number(existing?.certification_id) !== Number(certification.id)) {
      throw new Refuse(`「${certification.name}」證照已停用，不能新增或改掛課程；請先啟用證照。`, 409);
    }
    // 課程時數由單元合計衍生，不再手填（舊呼叫端帶 hours 也忽略）。
    // 沒帶費用欄位的舊呼叫端更新課程時，保留原本的費用與幣別。
    const keepFee = body.fee === undefined && existing;
    const fee = keepFee ? (existing.fee == null ? null : Number(existing.fee)) : moneyOf(body.fee);
    if (fee === undefined) throw new Refuse('課程費用必須是 0 以上的數字。');
    const currency = body.currency === undefined && existing ? existing.currency : CURRENCIES.has(body.currency) ? body.currency : 'PHP';
    return { name, certification_id: Number(body.certificationId), fee, currency, description: clean(body.description, 500), active: body.active === false ? false : true };
  }
  if (resource === 'unit') {
    if (!name) throw new Refuse('請輸入單元名稱。');
    const course = await owned('hr_tc_courses', body.courseId ?? existing?.course_id, centerId);
    if (!course) throw new Refuse('請選擇這個訓練中心的課程。');
    const hours = intOf(body.hours, 10000);
    if (hours === undefined) throw new Refuse('課程時數必須是 0 以上的整數。');
    let position = intOf(body.position, 1000);
    if (position === undefined) throw new Refuse('單元順序必須是 0 以上的整數。');
    // 沒填順序：更新時維持原順序，新增時排在最後。
    if (position === null) position = existing ? existing.position : ((await one('SELECT COALESCE(MAX(position),0)+1 AS n FROM hr_tc_course_units WHERE course_id=$1', [course.id])).n);
    return { course_id: course.id, position, name, name_en: clean(body.nameEn, 120), hours, topics: clean(body.topics, 1000),
      topics_en: clean(body.topicsEn, 1000), examples: clean(body.examples, 2000),
      // 舊呼叫端沒帶詞彙／對話時保留原內容。
      vocabulary: body.vocabulary === undefined && existing ? existing.vocabulary : clean(body.vocabulary, 4000),
      dialogue: body.dialogue === undefined && existing ? existing.dialogue : clean(body.dialogue, 4000),
      // 舊呼叫端沒帶場合分類時保留原內容。
      category: body.category === undefined && existing ? existing.category : clean(body.category, 60),
      category_en: body.categoryEn === undefined && existing ? existing.category_en : clean(body.categoryEn, 120) };
  }
  if (resource === 'class') {
    if (!name) throw new Refuse('請輸入班別名稱。');
    const course = await owned('hr_tc_courses', body.courseId, centerId);
    if (!course) throw new Refuse('請選擇這個訓練中心的課程。');
    if (!course.active && Number(existing?.course_id) !== Number(course.id)) {
      throw new Refuse(`「${course.name}」課程已停用，不能用來開新班或改掛班別；請先啟用課程。`, 409);
    }
    const certificationId = course.certification_id; // 班別的證照依課程而定，確保「依照證照」開班。
    const start = dateOf(body.trainingStartDate), end = dateOf(body.trainingEndDate);
    let teacherId = null;
    if (body.teacherId !== undefined && body.teacherId !== null && body.teacherId !== '') {
      const teacher = await owned('hr_tc_teachers', body.teacherId, centerId);
      if (!teacher) throw new Refuse('請選擇這個訓練中心的老師。');
      // 第 5 項：老師停用、證照停用、未持有或開課日前已過期的證照，不可指定授課。
      // 編輯班別且授課老師沒換時不回溯擋下（證照事後過期／停用不影響既有班別的其他編輯）。
      const unchangedTeacher = existing && Number(existing.teacher_id) === Number(teacher.id);
      if (!unchangedTeacher) {
        const certification = await owned('hr_tc_certifications', certificationId, centerId);
        const holding = await one('SELECT expires_date FROM hr_tc_teacher_certifications WHERE teacher_id=$1 AND certification_id=$2', [teacher.id, certificationId]);
        const check = teacherAssignmentCheck({ teacher, certification, holding, classStart: start, today: taipeiToday() });
        if (!check.ok) throw new Refuse(check.reason);
      }
      teacherId = teacher.id;
    }
    const exam = dateOf(body.examDate), issue = dateOf(body.certificateIssueDate);
    if (!start || !end) throw new Refuse('請輸入正確的訓練開始與結束日期。');
    if (exam === undefined || issue === undefined) throw new Refuse('考證日期或取證日期格式不正確。');
    if (end < start) throw new Refuse('訓練結束日期不可早於開始日期。');
    if (exam && exam < start) throw new Refuse('考證日期不可早於訓練開始日期。');
    if (issue && !exam) throw new Refuse('請先安排考證日期，再填寫取證日期。');
    if (issue && exam && issue < exam) throw new Refuse('取證日期不可早於考證日期。');
    const capacity = intOf(body.capacity, 10000);
    if (capacity === undefined) throw new Refuse('招生人數必須是 0 以上的整數。');
    // 上課日（第二輪第 15 項）：星期數字陣列（0=週日…6=週六）；空陣列＝未設定（期間內任一天
    // 可自簽）。舊呼叫端沒帶 classDays 時保留原設定，不默默清掉。
    const classDays = body.classDays === undefined && existing ? (existing.class_days || '') : formatClassDays(body.classDays);
    return { name, certification_id: certificationId, course_id: course.id, teacher_id: teacherId, training_start_date: start, training_end_date: end,
      exam_date: exam, exam_location: clean(body.examLocation, 200), certificate_issue_date: issue, capacity, note: clean(body.note, 500), class_days: classDays };
  }
  if (resource === 'batch') {
    const batchNo = clean(body.batchNo, 60);
    if (!batchNo) throw new Refuse('請輸入批次編號或名稱。');
    const applied = dateOf(body.appliedDate);
    if (applied === undefined) throw new Refuse('辦理日期格式不正確。');
    const status = BATCH_STATUSES.has(body.status) ? body.status : 'preparing';
    // 實際發證日期（第二輪第 14 項）：已發證必填實際日期，未填自動填今天（台北），
    // 個人紀錄 issued_date 用這個日期，不再用班別預計取證日。未發證時保留既有日期，
    // 之後再轉已發證若沒改日期就沿用；實際日期不可是未來。
    let issuedDate = body.issuedDate === undefined
      ? (existing?.issued_date ? String(existing.issued_date).slice(0, 10) : null)
      : dateOf(body.issuedDate);
    if (issuedDate === undefined) throw new Refuse('實際發證日期格式不正確。');
    if (issuedDate && issuedDate > taipeiToday()) throw new Refuse('實際發證日期不可是未來日期。');
    if (status === 'issued' && !issuedDate) issuedDate = taipeiToday();
    // 辦理人數由名單／全班報名人數衍生，不再手填（舊呼叫端帶 studentCount 也忽略）。
    return { batch_no: batchNo, applied_date: applied, issued_date: issuedDate, status, note: clean(body.note, 500) };
  }
  throw new Refuse('不支援的項目。');
}

const TABLES = { certification: 'hr_tc_certifications', teacher: 'hr_tc_teachers', course: 'hr_tc_courses', unit: 'hr_tc_course_units', class: 'hr_tc_classes', batch: 'hr_tc_batches' };
const LABELS = { certification: '證照', teacher: '老師', course: '課程', unit: '課程單元', class: '班別', batch: '證照批次' };
const nameOf = (resource, row) => resource === 'batch' ? row.batch_no : row.name;

function friendly(error) {
  if (error instanceof Refuse) return fail(error.message, error.status);
  if (error?.code === '23505') return fail('已有相同名稱的資料，請換一個名稱。', 409);
  if (error?.code === '23503') return fail('這筆資料還被課程、班別或其他資料使用，請先移除相關資料。', 409);
  console.error('hr_training_center_write_failed', error?.name || 'Error', error?.code || '');
  return fail('儲存失敗，請稍後再試。', 500);
}

// 操作紀錄：訓練中心的每一筆操作（系統管理者，或訓練中心會員自己）都寫入該訓練中心的操作紀錄，
// 只有系統管理者看得到（見 /api/hr/training-center/audit）；系統管理者的操作另外照舊寫入全站的系統管理員操作紀錄。
// 紀錄失敗只會寫 log，不影響原本的操作。
const ADMIN_LOG_ACTIONS = { create: '新增', update: '編輯', status: '更新', activate: '啟用', deactivate: '停用', delete: '刪除', register: '更新', enroll: '新增', unenroll: '刪除', nudge: '更新' };
async function record(ctx, { centerId, action, resource, id, name, phrase, detail = '' }) {
  if (!ctx.self) await recordAdminAction({ principal: ctx.principal, session: ctx.session, action: ADMIN_LOG_ACTIONS[action], type: `training-${resource}`, id, name, phrase });
  await recordTrainingCenterAction({ ctx, centerId, action, type: resource, id, name, phrase, detail });
}
const audit = (ctx, centerId, action, resource, row, phrase, detail = '') => record(ctx, { centerId, action, resource, id: row?.id, name: nameOf(resource, row || {}), phrase, detail });

// 一鍵催促學員：落後提醒（lagging）、學費催繳（tuition）、催簽同意書（consent）、催補文件（documents），
// 推播走收件匣＋網頁推播，並記錄催促次數與實際送達（沒送達不算催過，效果標記以送達為準）。
// 後端擋催錯對象：未繳費不能催學習（要催繳）、已繳費不能催繳、未開班不能催學習、
// 已簽同意書不能催簽、文件齊全不能催補。手動催冷卻（第 7 項）：同人同 kind 24 小時內擋下。
async function nudgeStudent(ctx, body) {
  const kind = body?.kind;
  if (!NUDGE_KINDS.includes(kind)) throw new Refuse('催促類型不正確。');
  await ensureStudentConsentSchema(pool).catch(() => {});
  const row = await one(`SELECT e.id, e.worker_id, e.payment_status, cl.center_id, cl.name AS class_name,
      to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
      to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
      co.name AS course_name, co.fee, co.currency, w.name AS worker_name, ctr.display_name AS center_name,
      COALESCE(tc.payment_instructions,'') AS payment_instructions,
      EXISTS(SELECT 1 FROM hr_worker_consents c WHERE c.worker_id=e.worker_id
        AND c.form_code='${CONSENT_FORM_CODE}' AND c.form_version='${CONSENT_FORM_VERSION}') AS consent_signed,
      ${missingDocumentsSql('w.id')} AS missing_documents,
      (SELECT COUNT(*)::int FROM hr_tc_course_units u WHERE u.course_id=cl.course_id) AS units_total,
      (SELECT COUNT(*)::int FROM hr_tc_unit_progress pr JOIN hr_tc_course_units u ON u.id=pr.unit_id
        WHERE pr.worker_id=e.worker_id AND u.course_id=cl.course_id) AS units_done,
      (SELECT MAX(n.created_at) FROM hr_tc_nudges n WHERE n.enrollment_id=e.id AND n.kind=$2) AS last_nudge_at
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id
    JOIN hr_workers w ON w.id=e.worker_id JOIN hr_members ctr ON ctr.id=cl.center_id
    LEFT JOIN hr_training_centers tc ON tc.id=cl.center_id
    WHERE e.id=$1`, [validId(body.enrollmentId) ? body.enrollmentId : 0, kind]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  scope(ctx, row.center_id);
  const today = taipeiDate();
  if (kind === 'tuition' && isPaid(row)) throw new Refuse('這位學員已繳費，不需要催繳。', 409);
  if (kind === 'lagging' && !isPaid(row)) throw new Refuse('這位學員尚未繳費，請改用催繳，不要催學習。', 409);
  if (kind === 'lagging' && row.training_start_date > today) throw new Refuse('這個班別尚未開班，不需要催學習。', 409);
  if (kind === 'consent' && row.consent_signed) throw new Refuse('這位學員已簽署同意書，不需要催簽。', 409);
  if (kind === 'documents' && !(row.missing_documents || []).length) throw new Refuse('這位學員的必要文件已齊全，不需要催補。', 409);
  const cooldown = nudgeCooldown({ lastAt: row.last_nudge_at });
  if (cooldown.blocked) {
    throw new Refuse(`這位學員 24 小時內已催促過（同類型），請約 ${cooldown.retryAfterHours} 小時後再催，避免騷擾。`, 409);
  }
  const noticeRow = { ...row, days_to_end: daysBetweenDates(today, row.training_end_date) };
  const sent = await notifyTcNudge({ kind, workerId: row.worker_id, row: noticeRow, today })
    .catch(error => { console.error('hr_tc_nudge_notify_failed', error?.message || 'Error'); return 0; });
  const saved = await one(`INSERT INTO hr_tc_nudges(enrollment_id, kind, actor_member_id, source, delivered_count) VALUES($1,$2,$3,'manual',$4)
    RETURNING (SELECT COUNT(*)::int FROM hr_tc_nudges WHERE enrollment_id=$1 AND kind=$2) AS nudge_count, created_at AS last_nudged_at`,
    [row.id, kind, ctx.principal?.id || null, sent]);
  const phrase = {
    tuition: `向${row.worker_name}催繳${row.class_name}班的學費`,
    lagging: `提醒${row.worker_name}回來上${row.class_name}班的課`,
    consent: `提醒${row.worker_name}簽署學員報名及同意書`,
    documents: `提醒${row.worker_name}補齊必要文件（${(row.missing_documents || []).join('、')}）`,
  }[kind];
  await record(ctx, { centerId: row.center_id, action: 'nudge', resource: 'enrollment-nudge', id: row.id, name: row.worker_name, detail: kind, phrase });
  return NextResponse.json({ ok: true, sent, nudgeCount: saved.nudge_count, lastNudgedAt: saved.last_nudged_at });
}

// ---- 批次學員名單（第 8 項）----
const BATCH_RESULTS = new Set(['pending', 'passed', 'failed']);
const enrolledWorkerIds = async classId => (await query('SELECT worker_id FROM hr_tc_enrollments WHERE class_id=$1 ORDER BY worker_id', [classId])).map(row => Number(row.worker_id));
// body.studentIds：未帶＝不動名單（舊呼叫端）；有帶必須是該班已報名學員的子集（預設全班由畫面勾選送出）。
async function validateStudentIds(body, classId) {
  if (body.studentIds === undefined) return null;
  if (!Array.isArray(body.studentIds)) throw new Refuse('批次學員名單格式不正確。');
  const ids = [...new Set(body.studentIds.map(Number))];
  if (ids.some(id => !validId(id))) throw new Refuse('批次學員名單格式不正確。');
  const enrolled = new Set(await enrolledWorkerIds(classId));
  if (ids.some(id => !enrolled.has(id))) throw new Refuse('批次名單只能勾選這個班別已報名的學員。');
  return ids;
}
// 存名單：移除未勾選者（其個人結果一併移除）、新增勾選者（結果預設 pending，保留既有結果與證書編號）。
async function saveBatchRoster(batchId, studentIds) {
  await pool.query('DELETE FROM hr_tc_batch_students WHERE batch_id=$1 AND NOT (worker_id = ANY($2::bigint[]))', [batchId, studentIds]);
  if (studentIds.length) {
    await pool.query(`INSERT INTO hr_tc_batch_students(batch_id,worker_id) SELECT $1,worker_id FROM unnest($2::bigint[]) AS worker_id
      ON CONFLICT(batch_id,worker_id) DO NOTHING`, [batchId, studentIds]);
  }
  await pool.query('UPDATE hr_tc_batches SET has_roster=TRUE,student_count=$2,updated_at=NOW() WHERE id=$1', [batchId, studentIds.length]);
}
// 批次影響的學員：有名單＝名單內未標「未過」者；舊批次無名單＝全班（維持舊行為）。
async function batchAudience(batch) {
  const cls = await one(`SELECT cl.name AS class_name, c.name AS certification_name FROM hr_tc_classes cl
    JOIN hr_tc_certifications c ON c.id=cl.certification_id WHERE cl.id=$1`, [batch.class_id]);
  if (!batch.has_roster) return { workerIds: await enrolledWorkerIds(batch.class_id), certificateNos: new Map(), ...cls };
  const rows = await query(`SELECT bs.worker_id,
      COALESCE(NULLIF(rec.certificate_no,''), bs.certificate_no) AS certificate_no
    FROM hr_tc_batch_students bs
    LEFT JOIN hr_tc_certification_records rec ON rec.batch_id=bs.batch_id AND rec.worker_id=bs.worker_id
    WHERE bs.batch_id=$1 AND bs.result<>'failed'`, [batch.id]);
  return {
    workerIds: rows.map(row => Number(row.worker_id)),
    certificateNos: new Map(rows.filter(row => row.certificate_no).map(row => [Number(row.worker_id), row.certificate_no])),
    ...cls,
  };
}
// 個人紀錄變更後重投影：案件必備證照跟著個人紀錄走（可退回），訓練狀態 certified
// 在已無 obtained 紀錄時退回結訓／訓練中；一般狀態只往前。盡力而為，失敗只記 log。
async function reprojectWorkerCertification(workerId) {
  try {
    await projectCertificationRecordsToCases(pool, workerId);
    const evidence = await one(`SELECT ${TRAINING_EVIDENCE_SQL} FROM hr_workers w WHERE w.id=$1`, [workerId]);
    if (evidence?.enrolled_classes?.length) {
      const current = await one('SELECT training_status FROM hr_worker_health_training WHERE worker_id=$1', [workerId]);
      const { status } = deriveTrainingStatus({ manualStatus: current?.training_status,
        classes: evidence.enrolled_classes, certificateApproved: evidence.certificate_approved, today: taipeiToday() });
      const retreat = current?.training_status === 'certified' && status !== 'certified'
        && !(evidence.certification_records || []).some(record => record.status === 'obtained');
      if ((TRAINING_STATUS_RANK[current?.training_status] ?? 0) < TRAINING_STATUS_RANK[status] || retreat) {
        await pool.query(`INSERT INTO hr_worker_health_training(worker_id,training_status,updated_by,updated_at)
          VALUES($1,$2,'system:cert-record',NOW())
          ON CONFLICT(worker_id) DO UPDATE SET training_status=EXCLUDED.training_status,
            updated_by=EXCLUDED.updated_by,updated_at=NOW()`, [workerId, status]);
        await pool.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
          SELECT c.id,'system','訓練狀態自動更新',$2 FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed'`,
        [workerId, retreat ? `${status}（取證紀錄更正／退回）` : status]);
      }
    }
    const runRows = async (sql, params) => (await pool.query(sql, params)).rows;
    await refreshWorkerCases(runRows, workerId, { openOnly: true });
  } catch (error) { console.error('hr_tc_cert_record_reproject_failed', error?.code || error?.name || 'Error'); }
}

// 批次證據同步進個人取證紀錄（第 14 項），再投影案件必備證照並重算階段；
// 已發證通知只給個人紀錄為 obtained 者（更正撤銷／未過者不通知）。
// 批次退回（issued→submitted／preparing）也走這裡，個人紀錄跟著退。盡力而為：
// 失敗只記 log，不讓批次儲存本身失敗（背景同步也會再同步一次）。
async function afterBatchProgress(batch, { notify = false, onlyWorkerIds = null, certificateNos = null } = {}) {
  try {
    const affected = await syncBatchCertificationRecords(pool, batch.id);
    // 證號輸入在同步後、通知前寫個人紀錄，通知帶得到新證號（第 14 項）。
    if (certificateNos?.length) await writeBatchCertificateNos(batch.id, certificateNos);
    const audience = await batchAudience(batch);
    const workerIds = [...new Set([...audience.workerIds, ...affected])]
      .filter(id => !onlyWorkerIds || onlyWorkerIds.includes(id));
    // 案件必備證照只由個人紀錄投影（唯一路徑）：更正過的紀錄不會被批次狀態推回去。
    for (const workerId of workerIds) await reprojectWorkerCertification(workerId);
    if (notify && batch.status === 'issued' && workerIds.length) {
      const obtained = await query(
        "SELECT worker_id FROM hr_tc_certification_records WHERE batch_id=$1 AND status='obtained'", [batch.id]);
      const notifyIds = obtained.length
        ? workerIds.filter(id => obtained.some(row => Number(row.worker_id) === id))
        : workerIds;
      if (notifyIds.length) {
        await notifyTcBatchIssuedToStudents({
          workerIds: notifyIds, certificationName: audience.certification_name, className: audience.class_name,
          certificateNos: audience.certificateNos,
        });
      }
    }
  } catch (error) { console.error('hr_tc_batch_progress_failed', error?.code || error?.name || 'Error'); }
}

// 批次名單證號輸入直接寫個人紀錄（第二輪第 14 項）：名單只留結果／證號輸入，
// 狀態一律讀個人紀錄；證號不再寫批次列，消除雙寫。同步後個人紀錄必存在
// （名單內學員各一筆）；明確輸入（含清除）覆寫編號，但不動更正過的狀態。
async function writeBatchCertificateNos(batchId, entries) {
  for (const entry of entries) {
    if (entry.certificateNo === undefined) continue;
    await pool.query(`UPDATE hr_tc_certification_records
      SET certificate_no=$3, updated_at=NOW() WHERE batch_id=$1 AND worker_id=$2`,
    [batchId, entry.workerId, entry.certificateNo]);
    // 清掉批次列舊證號，否則下次證據同步會把已清除／已改的編號從舊列補回來。
    await pool.query(`UPDATE hr_tc_batch_students SET certificate_no=''
      WHERE batch_id=$1 AND worker_id=$2`, [batchId, entry.workerId]);
  }
}

// 個人考證結果（通過／未過、證書編號）：舊批次先把全班名單 materialize（維持全班取證），再記個人結果。
async function updateBatchStudent(ctx, body) {
  const batch = await one('SELECT * FROM hr_tc_batches WHERE id=$1', [validId(body.batchId) ? body.batchId : 0]);
  if (!batch) throw new Refuse('找不到這個證照批次。', 404);
  const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [batch.class_id]);
  scope(ctx, cls.center_id);
  if (!validId(body.workerId)) throw new Refuse('請選擇學員。');
  const worker = await one('SELECT w.id, w.name FROM hr_workers w JOIN hr_tc_enrollments e ON e.worker_id=w.id AND e.class_id=$2 WHERE w.id=$1', [body.workerId, batch.class_id]);
  if (!worker) throw new Refuse('這位學員沒有報名這個班別。');
  const result = BATCH_RESULTS.has(body.result) ? body.result : 'pending';
  if (!batch.has_roster) await saveBatchRoster(batch.id, await enrolledWorkerIds(batch.class_id));
  // 證號輸入寫個人紀錄（第 14 項），不寫批次列：批次列只留考證結果輸入。
  // 沒送 certificateNo 就不動個人紀錄編號；有送（含空字串清除）同步後直接寫個人紀錄。
  const certificateNo = body.certificateNo === undefined ? undefined : clean(body.certificateNo, 80);
  await pool.query(`INSERT INTO hr_tc_batch_students(batch_id,worker_id,result,certificate_no,note,updated_at)
    VALUES($1,$2,$3,'',$4,NOW()) ON CONFLICT(batch_id,worker_id)
    DO UPDATE SET result=EXCLUDED.result,note=EXCLUDED.note,updated_at=NOW()`,
  [batch.id, worker.id, result, clean(body.note, 300)]);
  const resultName = { pending: '待確認', passed: '通過', failed: '未過' }[result];
  await record(ctx, { centerId: cls.center_id, action: 'status', resource: 'batch-student', id: batch.id, name: worker.name,
    detail: `${batch.batch_no}：${resultName}`, phrase: `將${worker.name}在證照批次 ${batch.batch_no} 的考證結果設為${resultName}` });
  // 個人結果同步進個人取證紀錄並投影（未過／退回也跟著退）；已發證且通過才通知學員取證。
  await afterBatchProgress({ ...batch, has_roster: true },
    { notify: batch.status === 'issued' && result === 'passed', onlyWorkerIds: [Number(worker.id)],
      certificateNos: [{ workerId: Number(worker.id), certificateNo }] });
  return NextResponse.json({ ok: true });
}

// 個人取證紀錄更正／退回（第 14 項）：狀態可退（revoked／failed／assessment…），
// 退回或撤銷必須填原因；更正過的紀錄不再被批次／CAV 證據同步覆寫。
// 權限不放寬：訓練中心只能更正自己中心的紀錄，或在本中心班別就讀學員的紀錄；管理者不限。
async function correctCertificationRecord(ctx, body) {
  const record = await one(`SELECT r.*, w.name AS worker_name,
      EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
        WHERE e.worker_id=r.worker_id AND cl.center_id=$2) AS enrolled_here
    FROM hr_tc_certification_records r JOIN hr_workers w ON w.id=r.worker_id WHERE r.id=$1`,
  [validId(body.recordId) ? body.recordId : 0, ctx.self ? ctx.centerId : 0]);
  if (!record) throw new Refuse('找不到這筆個人取證紀錄。', 404);
  if (ctx.self && Number(record.center_id) !== Number(ctx.centerId) && !record.enrolled_here) {
    throw new Refuse('沒有權限更正其他訓練中心的取證紀錄。', 403);
  }
  const status = clean(body.status, 30);
  if (!CERT_RECORD_STATUSES.includes(status)) throw new Refuse('取證狀態不正確。');
  const note = clean(body.note, 300);
  const retreat = record.status === 'obtained' && status !== 'obtained';
  if ((retreat || status === 'revoked' || status === 'failed') && !note) {
    throw new Refuse('退回或撤銷取證必須填寫更正原因。');
  }
  const issued = dateOf(body.issuedDate);
  if (issued === undefined) throw new Refuse('發證日期格式不正確。');
  if (issued && issued > taipeiToday()) throw new Refuse('實際發證日期不可是未來日期。');
  const actor = ctx.session?.user?.email || ctx.session?.user?.name || '';
  const centerId = record.center_id || ctx.centerId;
  const saved = await one(`UPDATE hr_tc_certification_records SET
      status=$2,
      certificate_no=CASE WHEN $3::text IS NULL THEN certificate_no ELSE $3 END,
      issued_date=CASE WHEN $4::date IS NULL THEN issued_date ELSE $4 END,
      corrected_by=$5, correction_note=$6, corrected_at=NOW(), updated_at=NOW()
    WHERE id=$1 RETURNING *`,
  [record.id, status, body.certificateNo === undefined ? null : clean(body.certificateNo, 80),
    issued, clean(actor, 200), note]);
  // 撤銷單一操作（第二輪第 13 項）：同一張證照可能有多筆來源撐著 obtained；
  // revokeAll=true 時同證照其他 obtained 來源一起退到同一狀態（各自留更正紀錄），
  // 不勾選則只退這一筆，並回傳還有幾筆撐著，畫面要講清楚。
  const siblings = await query('SELECT * FROM hr_tc_certification_records WHERE worker_id=$1', [record.worker_id]);
  let revokedTogether = 0;
  if (body.revokeAll === true && retreat) {
    const supporters = obtainedSupporters(siblings, record)
      .filter(row => !ctx.self || Number(row.center_id) === Number(ctx.centerId) || record.enrolled_here);
    for (const supporter of supporters) {
      await pool.query(`UPDATE hr_tc_certification_records SET status=$2,
          corrected_by=$3, correction_note=$4, corrected_at=NOW(), updated_at=NOW() WHERE id=$1`,
      [supporter.id, status, clean(actor, 200), note]);
      revokedTogether += 1;
    }
  }
  const after = await query('SELECT * FROM hr_tc_certification_records WHERE worker_id=$1', [record.worker_id]);
  const supportersRemaining = obtainedSupporters(after, saved).length;
  const statusName = { pending: '待確認', assessment: '考照中', obtained: '已取得', failed: '未過', revoked: '已撤銷' }[status];
  await record(ctx, { centerId, action: 'status', resource: 'certification-record', id: record.id, name: record.worker_name,
    detail: `${record.certification_name || record.case_certification_name || '取證'}：${record.status}→${status}${revokedTogether ? `（同證照另 ${revokedTogether} 筆來源一起退）` : ''}${supportersRemaining ? `（仍有 ${supportersRemaining} 筆來源撐著已取得）` : ''}${note ? `（${note}）` : ''}`,
    phrase: `更正${record.worker_name}的個人取證紀錄為${statusName}${note ? `（${note}）` : ''}` });
  await reprojectWorkerCertification(record.worker_id);
  // 取證撤銷／退回通知菲律賓仲介（雇主摘要）（第二輪第 12 項）；仍有來源撐著 obtained
  // 時不算真的撤銷，不通知，避免誤報。
  if (retreat && supportersRemaining === 0) {
    await notifyTcAgencyAlert({
      kind: 'cert_revoked', ref: `record:${record.id}:${status}:${saved.updated_at}`,
      workerId: record.worker_id, className: record.certification_name || record.case_certification_name || '',
      detail: note ? `更正原因：${note}` : '', cooldownDays: 3650,
    }).catch(error => console.error('hr_tc_cert_revoked_alert_failed', error?.message || 'Error'));
  }
  return NextResponse.json({ ok: true, record: saved, revokedTogether, supportersRemaining });
}

// 一筆報名的學習證據（與畫面例外清單同一口徑）：放行快照與發證前警告確認共用。
async function evidenceForEnrollment(enrollmentId) {
  const row = await one(`SELECT
      (SELECT COUNT(*)::int FROM hr_tc_course_units u WHERE u.course_id=cl.course_id) AS total_units,
      (SELECT COUNT(DISTINCT p.unit_id)::int FROM hr_tc_unit_progress p
        JOIN hr_tc_course_units u ON u.id=p.unit_id
        WHERE p.worker_id=e.worker_id AND u.course_id=cl.course_id) AS done_units,
      (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
        JOIN hr_tc_course_units u ON u.id=q.unit_id
        WHERE q.worker_id=e.worker_id AND u.course_id=cl.course_id) AS quiz_taken_units,
      (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
        JOIN hr_tc_course_units u ON u.id=q.unit_id
        WHERE q.worker_id=e.worker_id AND q.passed AND u.course_id=cl.course_id) AS quiz_passed_units,
      (SELECT COUNT(*)::int FROM hr_tc_attendance a
        WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed' AND a.status<>'leave') AS attendance_sessions,
      (SELECT COUNT(*)::int FROM hr_tc_attendance a
        WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed' AND a.status IN ('present','late')) AS attendance_attended,
      (SELECT COUNT(DISTINCT a.session_date)::int FROM hr_tc_attendance a
        WHERE a.class_id=cl.id AND a.worker_id=e.worker_id AND a.confirm_status='confirmed') AS attendance_days,
      (cl.training_start_date <= $2::date AND cl.training_end_date >= $2::date) AS attendance_expected
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.id=$1`,
  [enrollmentId, taipeiToday()]);
  return row ? learningEvidence(row) : null;
}

// 結訓證據未達標的確認放行（第 7 項＋第二輪第 11 項）：只留紀錄，不擋結訓；
// 放行當下把證據快照存下來（事後可稽核放行了什麼）；可取消放行（DELETE）。
async function saveCompletionOverride(ctx, body) {
  const row = await one(`SELECT e.id, cl.center_id, cl.name AS class_name, w.name AS worker_name FROM hr_tc_enrollments e
    JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id WHERE e.id=$1`,
  [validId(body.enrollmentId) ? body.enrollmentId : 0]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  scope(ctx, row.center_id);
  const actor = ctx.session?.user?.email || ctx.session?.user?.name || '';
  const evidence = await evidenceForEnrollment(row.id).catch(() => null);
  const snapshot = evidence ? { ...evidence, capturedAt: new Date().toISOString() } : null;
  await pool.query(`INSERT INTO hr_tc_completion_overrides(enrollment_id,note,confirmed_by,confirmed_at,evidence_snapshot)
    VALUES($1,$2,$3,NOW(),$4::jsonb) ON CONFLICT(enrollment_id)
    DO UPDATE SET note=EXCLUDED.note,confirmed_by=EXCLUDED.confirmed_by,confirmed_at=NOW(),
      evidence_snapshot=EXCLUDED.evidence_snapshot`,
  [row.id, clean(body.note, 300), clean(actor, 200), snapshot ? JSON.stringify(snapshot) : null]);
  await record(ctx, { centerId: row.center_id, action: 'status', resource: 'completion-override', id: row.id, name: row.worker_name,
    detail: `${row.class_name}${evidence ? `（證據快照：單元 ${evidence.unitPercent ?? '—'}%、測驗 ${evidence.quizPassPercent ?? '—'}%、出席 ${evidence.attendancePercent ?? '—'}%，未達標 ${evidence.reasons.join(',') || '無'}）` : ''}`,
    phrase: `確認放行${row.worker_name}（${row.class_name}）的結訓證據警告` });
  return NextResponse.json({ ok: true, evidenceSnapshot: snapshot });
}

// 逐日點名（第 16 項）：老師／中心人員一次送出整班出席狀態（畫面預設全到、再改缺席者）。
// 中心只能點自己班別；名單必須是該班已報名學員；日期必須在班別期間（訓練起訖，含考證日）內。
// 同一天重送是覆寫（upsert），記錄者與時間更新留痕。
async function saveAttendance(ctx, body) {
  const cls = await one(`SELECT id, center_id, name,
      to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
      to_char(training_end_date,'YYYY-MM-DD') AS training_end_date,
      to_char(exam_date,'YYYY-MM-DD') AS exam_date
    FROM hr_tc_classes WHERE id=$1`, [validId(body.classId) ? body.classId : 0]);
  if (!cls) throw new Refuse('找不到這個班別。', 404);
  scope(ctx, cls.center_id);
  const date = dateOf(body.date);
  if (!date) throw new Refuse('點名日期格式不正確。');
  if (!attendanceDateInRange({ date, startDate: cls.training_start_date, endDate: cls.training_end_date, examDate: cls.exam_date })) {
    throw new Refuse(`點名日期必須在班別期間內（${cls.training_start_date} ～ ${cls.exam_date && cls.exam_date > cls.training_end_date ? cls.exam_date : cls.training_end_date}）。`);
  }
  const { records, error } = validateAttendanceRecords(body);
  if (error) throw new Refuse(error);
  const enrolled = new Set(await enrolledWorkerIds(cls.id));
  if (records.some(record => !enrolled.has(record.workerId))) throw new Refuse('出席名單只能包含這個班別已報名的學員。');
  const actor = clean(ctx.session?.user?.name || ctx.session?.user?.email || '', 200);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const record of records) {
      // 中心點名即確認：覆寫學員自簽（pending／rejected）時來源改 center、狀態改 confirmed，
      // 這也是中心更正自簽的入口（改遲到／缺席／請假都走這裡）。
      await client.query(`INSERT INTO hr_tc_attendance(class_id,worker_id,session_date,status,source,confirm_status,recorded_by_member_id,recorded_by,confirmed_by,confirmed_at)
        VALUES($1,$2,$3,$4,'center','confirmed',$5,$6,$6,NOW()) ON CONFLICT(class_id,worker_id,session_date)
        DO UPDATE SET status=EXCLUDED.status,source='center',confirm_status='confirmed',
          recorded_by_member_id=EXCLUDED.recorded_by_member_id,recorded_by=EXCLUDED.recorded_by,
          confirmed_by=EXCLUDED.confirmed_by,confirmed_at=NOW(),updated_at=NOW()`,
      [cls.id, record.workerId, date, record.status, ctx.principal?.id || null, actor]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  const counts = records.reduce((acc, record) => ({ ...acc, [record.status]: (acc[record.status] || 0) + 1 }), {});
  const summary = Object.entries(counts).map(([status, n]) => `${ATTENDANCE_STATUS_ZH[status]} ${n}`).join('、');
  await record(ctx, { centerId: cls.center_id, action: 'update', resource: 'attendance', id: cls.id, name: cls.name,
    detail: `${date}：${summary}`, phrase: `記錄了${cls.name}班 ${date} 的出席（${summary}）` });
  return NextResponse.json({ ok: true, date, saved: records.length });
}

// 確認／駁回學員自簽（第二輪第 15 項）：中心事後確認，確認時可同時更正狀態
// （自簽預設出席，實際遲到／請假在此改）。只處理 source='self' 且 pending 的紀錄——
// 中心自己點的紀錄不走這裡（更正走點名覆寫）；已確認／已駁回的不重複處理，
// 回傳實際處理筆數。駁回保留紀錄（rejected）供查核，不計入出席率。
async function decideAttendanceConfirmations(ctx, body) {
  const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1',
    [validId(body.classId) ? body.classId : 0]);
  if (!cls) throw new Refuse('找不到這個班別。', 404);
  scope(ctx, cls.center_id);
  const date = dateOf(body.date);
  if (!date) throw new Refuse('日期格式不正確。');
  const { decisions, error } = validateAttendanceDecisions(body);
  if (error) throw new Refuse(error);
  const actor = clean(ctx.session?.user?.name || ctx.session?.user?.email || '', 200);
  let confirmed = 0, rejected = 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of decisions) {
      const updated = item.decision === 'confirm'
        ? await client.query(`UPDATE hr_tc_attendance
            SET confirm_status='confirmed', status=COALESCE($4, status),
                confirmed_by=$5, confirmed_at=NOW(), updated_at=NOW()
            WHERE class_id=$1 AND worker_id=$2 AND session_date=$3
              AND source='self' AND confirm_status='pending'`,
          [cls.id, item.workerId, date, item.status, actor])
        : await client.query(`UPDATE hr_tc_attendance
            SET confirm_status='rejected', confirmed_by=$4, confirmed_at=NOW(), updated_at=NOW()
            WHERE class_id=$1 AND worker_id=$2 AND session_date=$3
              AND source='self' AND confirm_status='pending'`,
          [cls.id, item.workerId, date, actor]);
      if (updated.rowCount) { if (item.decision === 'confirm') confirmed += 1; else rejected += 1; }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  if (!confirmed && !rejected) throw new Refuse('這些自簽紀錄已處理過（或不是待確認的自簽），請重新整理。', 409);
  const summary = [confirmed ? `確認 ${confirmed} 位` : '', rejected ? `駁回 ${rejected} 位` : ''].filter(Boolean).join('、');
  await record(ctx, { centerId: cls.center_id, action: 'update', resource: 'attendance', id: cls.id, name: cls.name,
    detail: `${date} 自簽：${summary}`, phrase: `${summary}（${cls.name}班 ${date} 學員自簽）` });
  return NextResponse.json({ ok: true, date, confirmed, rejected });
}

// 結業證書發證（第 16 項＋第二輪第 11、13 項）：結訓（訓練結束日已過）或個人取證紀錄
// 已取得者可發（資格改讀個人紀錄，不再讀批次舊證據，已更正撤銷者不放行）。
// 證據未達標且無確認放行紀錄時，發證前先回警告要求確認（confirmEvidenceWarning），
// 確認後照發——警告確認、不硬擋既有流程。同一報名只發一張：重複呼叫回傳既有證書（不換號）。
// 編號 TC-{中心}-{年}-{流水} 在交易內以 advisory lock 依中心遞增，流水取現有最大號 +1
// （只增不減，刪證書不重用同號），UNIQUE 約束防重複；證照編號快照自個人紀錄。
async function issueCompletionCertificateFor(ctx, enrollmentId, { confirmEvidenceWarning = false } = {}) {
  const row = await one(`SELECT e.id AS enrollment_id, e.worker_id, cl.id AS class_id, cl.center_id,
      cl.name AS class_name, co.name AS course_name, cert.name AS certification_name,
      ctr.display_name AS center_name, w.name AS student_name,
      to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
      to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
      EXISTS(SELECT 1 FROM hr_tc_certification_records r
        WHERE r.worker_id=e.worker_id AND r.status='obtained'
          AND (r.class_id=cl.id OR r.certification_name=cert.name)) AS record_obtained,
      (SELECT r.certificate_no FROM hr_tc_certification_records r
        WHERE r.worker_id=e.worker_id AND r.certificate_no<>''
          AND (r.class_id=cl.id OR r.certification_name=cert.name)
        ORDER BY (r.status='obtained') DESC, r.updated_at DESC LIMIT 1) AS batch_certificate_no,
      EXISTS(SELECT 1 FROM hr_tc_completion_overrides o WHERE o.enrollment_id=e.id) AS overridden
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
    JOIN hr_tc_courses co ON co.id=cl.course_id JOIN hr_tc_certifications cert ON cert.id=cl.certification_id
    JOIN hr_members ctr ON ctr.id=cl.center_id JOIN hr_workers w ON w.id=e.worker_id
    WHERE e.id=$1`, [validId(enrollmentId) ? enrollmentId : 0]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  scope(ctx, row.center_id);
  const existing = await one(`SELECT id, enrollment_id, class_id, worker_id, certificate_no, batch_certificate_no,
      student_name, course_name, certification_name, class_name, center_name,
      to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
      to_char(training_end_date,'YYYY-MM-DD') AS training_end_date, issued_by, issued_at
    FROM hr_tc_completion_certificates WHERE enrollment_id=$1`, [row.enrollment_id]);
  if (existing) return { alreadyIssued: true, certificate: existing, notified: 0, row };
  const eligibility = certificateEligibility({ endDate: row.training_end_date, today: taipeiToday(), recordObtained: row.record_obtained });
  if (!eligibility.ok) return null; // 尚未結訓且個人紀錄未取得：單發由呼叫端報錯，批次發跳過
  // 發證前證據警告確認（第二輪第 11 項）：未達標且沒有放行紀錄，先要求確認才發；
  // 批次發同樣不靜默繞過——回傳 evidenceWarning 由批次彙總後經確認再發。
  const evidence = await evidenceForEnrollment(row.enrollment_id).catch(() => null);
  if (evidence && !evidence.met && !row.overridden && confirmEvidenceWarning !== true) {
    return { evidenceWarning: true, evidence, row };
  }
  const actor = clean(ctx.session?.user?.name || ctx.session?.user?.email || '', 200);
  const year = Number(taipeiToday().slice(0, 4));
  const client = await pool.connect();
  let certificate;
  try {
    await client.query('BEGIN');
    // 同中心同時發證序列化，流水號才不會撞號（UNIQUE 約束是最後防線）。
    await client.query('SELECT pg_advisory_xact_lock($1)', [Number(row.center_id)]);
    const again = (await client.query('SELECT id FROM hr_tc_completion_certificates WHERE enrollment_id=$1', [row.enrollment_id])).rows[0];
    if (again) {
      await client.query('COMMIT');
      certificate = await one(`SELECT id, enrollment_id, class_id, worker_id, certificate_no, batch_certificate_no,
          student_name, course_name, certification_name, class_name, center_name,
          to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(training_end_date,'YYYY-MM-DD') AS training_end_date, issued_by, issued_at
        FROM hr_tc_completion_certificates WHERE id=$1`, [again.id]);
      return { alreadyIssued: true, certificate, notified: 0, row };
    }
    // 流水號只增不減（第二輪第 13 項）：取現有最大流水 +1，刪掉證書也不重用同號。
    const serial = (await client.query(
      `SELECT COALESCE(MAX(NULLIF(regexp_replace(certificate_no, '^TC-[0-9]+-[0-9]+-', ''), '')::int), 0) + 1 AS n
       FROM hr_tc_completion_certificates WHERE center_id=$1 AND certificate_no LIKE $2`,
      [row.center_id, `TC-${Number(row.center_id)}-${year}-%`])).rows[0].n;
    const certificateNo = completionCertificateNo({ centerId: row.center_id, year, serial });
    certificate = (await client.query(`INSERT INTO hr_tc_completion_certificates
      (enrollment_id,center_id,class_id,worker_id,certificate_no,batch_certificate_no,student_name,
       course_name,certification_name,class_name,center_name,training_start_date,training_end_date,issued_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING id, enrollment_id, class_id, worker_id, certificate_no, batch_certificate_no,
        student_name, course_name, certification_name, class_name, center_name,
        to_char(training_start_date,'YYYY-MM-DD') AS training_start_date,
        to_char(training_end_date,'YYYY-MM-DD') AS training_end_date, issued_by, issued_at`,
    [row.enrollment_id, row.center_id, row.class_id, row.worker_id, certificateNo, row.batch_certificate_no || '',
      row.student_name, row.course_name, row.certification_name, row.class_name, row.center_name,
      row.training_start_date, row.training_end_date, actor])).rows[0];
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  await record(ctx, { centerId: row.center_id, action: 'create', resource: 'completion-certificate', id: certificate.id, name: row.student_name,
    detail: `${certificate.certificate_no}${evidence && !evidence.met ? `（證據未達標${row.overridden ? '，已確認放行' : '，發證時確認警告'}：${evidence.reasons.join(',')}）` : ''}`, phrase: `發給${row.student_name}結業證書（${row.class_name}，編號 ${certificate.certificate_no}）` });
  // 發證即推播學員（第二輪第 5 項）：盡力而為，推播失敗不影響已發的證書。
  const notified = await notifyCompletionCertificateIssued({
    workerId: row.worker_id, className: row.class_name,
    certificateNo: certificate.certificate_no, centerName: row.center_name,
  }).catch(error => { console.error('hr_tc_completion_certificate_notice_failed', error?.message || 'Error'); return 0; });
  return { alreadyIssued: false, certificate, notified, row };
}

async function issueCompletionCertificate(ctx, body) {
  const result = await issueCompletionCertificateFor(ctx, body.enrollmentId,
    { confirmEvidenceWarning: body.confirmEvidenceWarning === true });
  if (!result) throw new Refuse('這個班別尚未結訓（訓練結束日未過），且個人取證紀錄尚未取得，結訓或取證後才能發結業證書。', 409);
  if (result.evidenceWarning) {
    return NextResponse.json({
      error: '學習證據未達標且沒有確認放行紀錄，請確認後再發證。',
      code: 'evidence_warning', evidence: result.evidence,
    }, { status: 409 });
  }
  const { row, ...rest } = result;
  return NextResponse.json({ ok: true, ...rest });
}

// 班別層一鍵發全部（第二輪第 5、10 項）：該班所有符合資格（已結訓或個人紀錄已取得）
// 且尚未發證的學員一次發完；已發證跳過、未符合資格跳過並計數，不整批失敗。
// 證據未達標且無放行紀錄者不靜默繞過警告：先跳過並彙總 warningStudents，
// 中心確認後帶 confirmEvidenceWarning 重送才發（與單發警告確認一致）。
async function issueCompletionCertificatesForClass(ctx, body) {
  const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [validId(body.classId) ? body.classId : 0]);
  if (!cls) throw new Refuse('找不到這個班別。', 404);
  scope(ctx, cls.center_id);
  const enrollments = await query('SELECT id FROM hr_tc_enrollments WHERE class_id=$1 ORDER BY id', [cls.id]);
  let issued = 0, alreadyIssued = 0, skipped = 0, notified = 0;
  const certificates = [];
  const warningStudents = [];
  for (const enrollment of enrollments) {
    try {
      const result = await issueCompletionCertificateFor(ctx, enrollment.id,
        { confirmEvidenceWarning: body.confirmEvidenceWarning === true });
      if (!result) skipped += 1; // 尚未符合資格（未結訓且個人紀錄未取得）
      else if (result.evidenceWarning) warningStudents.push({
        enrollmentId: enrollment.id, workerName: result.row.student_name,
        reasons: result.evidence?.reasons || [],
      });
      else if (result.alreadyIssued) alreadyIssued += 1;
      else { issued += 1; notified += result.notified || 0; certificates.push(result.certificate); }
    } catch (error) {
      if (error instanceof Refuse && error.status === 409) skipped += 1;
      else throw error;
    }
  }
  if (issued) {
    await record(ctx, { centerId: cls.center_id, action: 'create', resource: 'completion-certificate', id: cls.id, name: cls.name,
      detail: `批次發證 ${issued} 張`, phrase: `批次發給${cls.name}班 ${issued} 位學員結業證書` });
  }
  return NextResponse.json({ ok: true, classId: cls.id, issued, alreadyIssued, skipped, notified, certificates,
    warningSkipped: warningStudents.length, warningStudents });
}


// ---- 第二輪第 9、10 項：繳費回報核准、報名意願核准、批次記收費、批次結果整表、結訓批次發證 ----

// 學員「我已繳費」回報的中心決策：一鍵核准（以回報金額記收費，可改金額／方式）或退回（清回報）。
// 核准金額未滿課程費用＝部分繳費（只開預覽），補齊核准後才開通並通知。
async function decidePaymentReport(ctx, body) {
  const row = await one(`SELECT e.id, e.worker_id, e.payment_status, e.payment_reported_at,
      e.payment_reported_amount, e.payment_reported_method, e.payment_reported_note,
      cl.center_id, cl.name AS class_name, co.fee, co.currency, w.name AS worker_name
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id
    JOIN hr_workers w ON w.id=e.worker_id WHERE e.id=$1`, [validId(body.enrollmentId) ? body.enrollmentId : 0]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  scope(ctx, row.center_id);
  if (!row.payment_reported_at) throw new Refuse('這位學員目前沒有待確認的繳費回報。', 409);
  if (body.decision === 'reject') {
    await pool.query(`UPDATE hr_tc_enrollments SET payment_reported_at=NULL, payment_reported_amount=NULL,
      payment_reported_method='', payment_reported_note='' WHERE id=$1`, [row.id]);
    await record(ctx, { centerId: row.center_id, action: 'status', resource: 'payment-report', id: row.id, name: row.worker_name,
      detail: row.class_name, phrase: `退回${row.worker_name}在${row.class_name}班的繳費回報（未確認收到）` });
    return NextResponse.json({ ok: true, decision: 'rejected' });
  }
  if (body.decision !== 'approve') throw new Refuse('請選擇核准或退回。');
  const today = taipeiToday();
  const { fields, error, partial } = paymentFieldsOf({
    paid: true,
    amountPaid: body.amountPaid ?? (row.payment_reported_amount == null ? undefined : Number(row.payment_reported_amount)),
    currency: body.currency || row.currency,
    method: body.method || row.payment_reported_method || 'cash',
    paidDate: body.paidDate || today,
    note: body.note ?? row.payment_reported_note ?? '',
  }, row, today);
  if (error) throw new Refuse(error);
  const keys = Object.keys(fields);
  await pool.query(`UPDATE hr_tc_enrollments SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')},
    payment_reported_at=NULL, payment_reported_amount=NULL, payment_reported_method='', payment_reported_note=''
    WHERE id=$1`, [row.id, ...keys.map(key => fields[key])]);
  await record(ctx, { centerId: row.center_id, action: 'status', resource: 'payment-report', id: row.id, name: row.worker_name,
    detail: row.class_name,
    phrase: partial
      ? `核准${row.worker_name}在${row.class_name}班的繳費回報，部分收費 ${fields.payment_currency} ${fields.amount_paid}（僅開預覽）`
      : `核准${row.worker_name}在${row.class_name}班的繳費回報，已收學費 ${fields.payment_currency} ${fields.amount_paid}` });
  if (fields.payment_status === 'paid' && row.payment_status !== 'paid') {
    await notifyTuitionPaid({ workerId: row.worker_id, workerName: row.worker_name, centerId: row.center_id,
      className: row.class_name, amount: `${fields.payment_currency} ${fields.amount_paid}` })
      .catch(error => console.error('hr_tc_paid_notice_failed', error?.message || 'Error'));
  }
  return NextResponse.json({ ok: true, decision: 'approved', paymentStatus: fields.payment_status, partial: Boolean(partial) });
}

// 學員報名／候補意願的中心決策：核准才真的入班（名額與跨中心規則同批次報名），婉拒只改狀態。
async function decideEnrollmentRequest(ctx, body) {
  const req = await one(`SELECT r.id, r.worker_id, r.center_id, r.class_id, r.kind, r.status,
      cl.name AS class_name, cl.capacity, w.name AS worker_name
    FROM hr_tc_enrollment_requests r JOIN hr_tc_classes cl ON cl.id=r.class_id JOIN hr_workers w ON w.id=r.worker_id
    WHERE r.id=$1`, [validId(body.requestId) ? body.requestId : 0]);
  if (!req) throw new Refuse('找不到這筆報名意願。', 404);
  scope(ctx, req.center_id);
  if (req.status !== 'pending') throw new Refuse('這筆報名意願已經處理過了。', 409);
  const actor = clean(ctx.session?.user?.name || ctx.session?.user?.email || '', 200);
  if (body.decision === 'reject') {
    await pool.query("UPDATE hr_tc_enrollment_requests SET status='rejected', decided_by=$2, decided_at=NOW(), updated_at=NOW() WHERE id=$1", [req.id, actor]);
    await record(ctx, { centerId: req.center_id, action: 'status', resource: 'enrollment-request', id: req.id, name: req.worker_name,
      detail: req.class_name, phrase: `婉拒${req.worker_name}${req.kind === 'waitlist' ? '候補' : '報名'}${req.class_name}班的意願` });
    await notifyTcEnrollmentRequestDecided({ workerId: req.worker_id, className: req.class_name, approved: false })
      .catch(error => console.error('hr_tc_request_notice_failed', error?.message || 'Error'));
    return NextResponse.json({ ok: true, decision: 'rejected' });
  }
  if (body.decision !== 'approve') throw new Refuse('請選擇核准或婉拒。');
  const client = await pool.connect();
  let enrollmentId = null;
  try {
    await client.query('BEGIN');
    const cls = (await client.query('SELECT id, capacity FROM hr_tc_classes WHERE id=$1 FOR UPDATE', [req.class_id])).rows[0];
    const existing = (await client.query('SELECT id FROM hr_tc_enrollments WHERE class_id=$1 AND worker_id=$2', [req.class_id, req.worker_id])).rows[0];
    if (!existing) {
      if (ctx.self) {
        const other = (await client.query(`SELECT NOT (${centerScopeSql('$1', '$2')}) AS in_other_center`, [req.center_id, req.worker_id])).rows[0];
        if (other?.in_other_center) throw new Refuse(`${req.worker_name}正在其他訓練中心的班別受訓，不可報名到這個中心。`, 403);
      }
      if (cls.capacity) {
        const used = (await client.query('SELECT COUNT(*)::int AS n FROM hr_tc_enrollments WHERE class_id=$1', [req.class_id])).rows[0];
        if (used.n >= cls.capacity) throw new Refuse(`這個班別已額滿（${used.n} / ${cls.capacity}），意願保留待處理。`, 409);
      }
      enrollmentId = (await client.query('INSERT INTO hr_tc_enrollments(class_id, worker_id) VALUES($1,$2) RETURNING id', [req.class_id, req.worker_id])).rows[0].id;
    } else enrollmentId = existing.id;
    await client.query("UPDATE hr_tc_enrollment_requests SET status='approved', decided_by=$2, decided_at=NOW(), updated_at=NOW() WHERE id=$1", [req.id, actor]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  await record(ctx, { centerId: req.center_id, action: 'enroll', resource: 'enrollment-request', id: req.id, name: req.worker_name,
    detail: req.class_name, phrase: `核准${req.worker_name}的${req.kind === 'waitlist' ? '候補' : '報名'}意願，加入${req.class_name}班` });
  await notifyTcEnrollmentRequestDecided({ workerId: req.worker_id, className: req.class_name, approved: true })
    .catch(error => console.error('hr_tc_request_notice_failed', error?.message || 'Error'));
  return NextResponse.json({ ok: true, decision: 'approved', enrollmentId });
}

// 批次記收費（第 10 項）：勾選多位學員一次記收費；任一筆跨中心或格式錯誤整批拒絕，不部分儲存。
async function bulkRecordPayment(ctx, body) {
  const { items, error: itemsError } = bulkPaymentItemsOf(body);
  if (itemsError) throw new Refuse(itemsError);
  const ids = items.map(item => item.enrollmentId);
  const rows = await query(`SELECT e.id, e.worker_id, e.payment_status, cl.center_id, cl.name AS class_name,
      co.fee, co.currency, w.name AS worker_name
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id
    JOIN hr_workers w ON w.id=e.worker_id WHERE e.id = ANY($1::bigint[])`, [ids]);
  if (rows.length !== ids.length) throw new Refuse('找不到其中一筆報名，整批未儲存。', 404);
  const byId = new Map(rows.map(row => [Number(row.id), row]));
  for (const row of rows) scope(ctx, row.center_id);
  const today = taipeiToday();
  const prepared = items.map(item => {
    const row = byId.get(item.enrollmentId);
    const { fields, error, partial } = paymentFieldsOf({
      paid: true, amountPaid: item.amountPaid, method: item.method, paidDate: item.paidDate || today, note: item.note,
      currency: row.currency,
    }, row, today);
    if (error) throw new Refuse(`${row.worker_name}：${error}整批未儲存。`);
    return { row, fields, partial: Boolean(partial) };
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const { row, fields } of prepared) {
      const keys = Object.keys(fields);
      await client.query(`UPDATE hr_tc_enrollments SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')},
        payment_reported_at=NULL, payment_reported_amount=NULL, payment_reported_method='', payment_reported_note=''
        WHERE id=$1`, [row.id, ...keys.map(key => fields[key])]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  for (const { row, fields, partial } of prepared) {
    await record(ctx, { centerId: row.center_id, action: 'update', resource: 'enrollment-payment', id: row.id, name: row.worker_name, detail: row.class_name,
      phrase: partial
        ? `批次記收費：記錄${row.worker_name}在${row.class_name}班部分收費 ${fields.payment_currency} ${fields.amount_paid}（僅開預覽）`
        : `批次記收費：記錄${row.worker_name}在${row.class_name}班已收學費 ${fields.payment_currency} ${fields.amount_paid}` });
    if (fields.payment_status === 'paid' && row.payment_status !== 'paid') {
      await notifyTuitionPaid({ workerId: row.worker_id, workerName: row.worker_name, centerId: row.center_id,
        className: row.class_name, amount: `${fields.payment_currency} ${fields.amount_paid}` })
        .catch(error => console.error('hr_tc_paid_notice_failed', error?.message || 'Error'));
    }
  }
  return NextResponse.json({ ok: true, results: prepared.map(({ row, fields, partial }) => ({
    enrollmentId: row.id, workerName: row.worker_name, paymentStatus: fields.payment_status, partial,
  })) });
}

// 批次結果整表儲存（第 10 項）：全部通過＋改例外，或整表逐人結果一次送出；
// 不在名單內的人整批拒絕。舊批次先 materialize 全班名單（維持舊語意）。
async function saveBatchResults(ctx, body) {
  const batch = await one('SELECT * FROM hr_tc_batches WHERE id=$1', [validId(body.batchId) ? body.batchId : 0]);
  if (!batch) throw new Refuse('找不到這個證照批次。', 404);
  const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [batch.class_id]);
  scope(ctx, cls.center_id);
  const rosterIds = batch.has_roster
    ? (await query('SELECT worker_id FROM hr_tc_batch_students WHERE batch_id=$1', [batch.id])).map(row => Number(row.worker_id))
    : await enrolledWorkerIds(batch.class_id);
  const { entries, error } = batchResultsOf(body, rosterIds);
  if (error) throw new Refuse(error);
  const existing = new Map((await query('SELECT worker_id, result, certificate_no, note FROM hr_tc_batch_students WHERE batch_id=$1', [batch.id]))
    .map(row => [Number(row.worker_id), row]));
  if (!batch.has_roster) await saveBatchRoster(batch.id, rosterIds);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const entry of entries) {
      const before = existing.get(entry.workerId) || {};
      // 證號不寫批次列（第 14 項）：整表同步後由 writeBatchCertificateNos 寫個人紀錄。
      await client.query(`INSERT INTO hr_tc_batch_students(batch_id,worker_id,result,certificate_no,note,updated_at)
        VALUES($1,$2,$3,'',$4,NOW()) ON CONFLICT(batch_id,worker_id)
        DO UPDATE SET result=EXCLUDED.result,note=EXCLUDED.note,updated_at=NOW()`,
      [batch.id, entry.workerId, entry.result,
        entry.note !== undefined ? entry.note : (before.note || '')]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client.release(); }
  const counts = entries.reduce((acc, entry) => ({ ...acc, [entry.result]: (acc[entry.result] || 0) + 1 }), {});
  await record(ctx, { centerId: cls.center_id, action: 'status', resource: 'batch-student', id: batch.id, name: batch.batch_no,
    detail: `${batch.batch_no}：整表儲存 ${entries.length} 人`,
    phrase: `整表儲存證照批次 ${batch.batch_no} 的考證結果（通過 ${counts.passed || 0}、未過 ${counts.failed || 0}、待確認 ${counts.pending || 0}）` });
  const passedIds = entries.filter(entry => entry.result === 'passed').map(entry => entry.workerId);
  await afterBatchProgress({ ...batch, has_roster: true },
    { notify: batch.status === 'issued' && passedIds.length > 0, onlyWorkerIds: entries.map(entry => entry.workerId),
      certificateNos: entries });
  return NextResponse.json({ ok: true, saved: entries.length, counts });
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return fail('Invalid request origin', 403);
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  let body;
  try { body = await request.json(); } catch { return fail('資料格式不正確。'); }
  const resource = body?.resource;
  try {
    await ensureTrainingCenterSchema();
    // 老師持有證照：新增或更新一筆持證紀錄。
    if (resource === 'teacher-certification') {
      const center = await requireCenter(ctx.self ? ctx.centerId : body.centerId);
      const teacher = await owned('hr_tc_teachers', body.teacherId, center.id);
      const certification = await owned('hr_tc_certifications', body.certificationId, center.id);
      if (!teacher || !certification) throw new Refuse('請選擇這個訓練中心的老師與證照。');
      const existingHolding = await one('SELECT id FROM hr_tc_teacher_certifications WHERE teacher_id=$1 AND certification_id=$2', [teacher.id, certification.id]);
      if (!existingHolding && (!teacher.active || !certification.active)) {
        throw new Refuse(!teacher.active
          ? `${teacher.name}老師已停用，不能登記新的證照；請先啟用老師。`
          : `「${certification.name}」證照已停用，不能登記新的老師證照；請先啟用證照。`, 409);
      }
      const issued = dateOf(body.issuedDate), expires = dateOf(body.expiresDate);
      if (issued === undefined || expires === undefined) throw new Refuse('發證日期或有效期限格式不正確。');
      // 有效期限必填或明確勾選無期限（第二輪第 6 項）：空白不再默默當無期限，
      // 否則到期提醒與排課資格都會漏掉這張證照。
      if (!expires && body.noExpiry !== true) throw new Refuse('請填寫證照有效期限；若證照無期限，請勾選「無期限」。');
      if (expires && body.noExpiry === true) throw new Refuse('已填有效期限時不要勾選「無期限」，請二選一。');
      if (issued && expires && expires < issued) throw new Refuse('有效期限不可早於發證日期。');
      const saved = await one(`INSERT INTO hr_tc_teacher_certifications(teacher_id,certification_id,certificate_no,issued_date,expires_date)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(teacher_id,certification_id)
        DO UPDATE SET certificate_no=EXCLUDED.certificate_no, issued_date=EXCLUDED.issued_date, expires_date=EXCLUDED.expires_date RETURNING id`,
        [teacher.id, certification.id, clean(body.certificateNo, 80), issued, expires]);
      await record(ctx, { centerId: center.id, action: 'register', resource: 'teacher-certification', id: saved.id, name: teacher.name, detail: certification.name,
        phrase: `登記${center.display_name}的${teacher.name}老師持有${certification.name}證照` });
      return NextResponse.json({ ok: true, id: saved.id });
    }
    // 匯入預設課程（例如中文 A1）：把整門課程與所有單元放到這個訓練中心底下；可重複執行，只補缺的單元。
    if (resource === 'import-course') {
      const center = await requireCenter(ctx.self ? ctx.centerId : body.centerId);
      const def = Object.hasOwn(DEFAULT_COURSES, body.courseKey) ? DEFAULT_COURSES[body.courseKey] : null;
      if (!def) throw new Refuse('找不到這個預設課程。');
      const result = await importDefaultCourse(pool, center.id, body.courseKey);
      await record(ctx, { centerId: center.id, action: 'create', resource: 'course', id: result.courseId, name: def.name,
        phrase: `匯入了預設課程「${def.name}」到${center.display_name}（新增 ${result.added} 個單元，共 ${result.total} 個）` });
      return NextResponse.json({ ok: true, ...result });
    }
    if (resource === 'nudge') return await nudgeStudent(ctx, body);
    if (resource === 'enrollment') {
      // 第 4 項批次報名：workerIds 多選一次送出，相容舊的單一 workerId。
      // 名額不足整批拒絕（不部分報名）；已報名本班者不重複計名額。
      const { workerIds, error: idsError } = enrollmentWorkerIdsOf(body);
      if (idsError) throw new Refuse(idsError);
      const client = await pool.connect();
      let enrolledRows = [];
      let cls;
      try {
        await client.query('BEGIN');
        const run = async (sql, params) => (await client.query(sql, params)).rows;
        cls = (await run('SELECT id, center_id, name, capacity FROM hr_tc_classes WHERE id=$1 FOR UPDATE', [validId(body.classId) ? body.classId : 0]))[0];
        if (!cls) throw new Refuse('請選擇班別。');
        scope(ctx, cls.center_id);
        const workers = await run(`SELECT w.id, w.name, ${missingDocumentsSql('w.id')} AS missing_documents,
            ${ctx.self ? `NOT (${centerScopeSql('$2', 'w.id')})` : 'FALSE'} AS in_other_center
          FROM hr_workers w WHERE w.id = ANY($1::bigint[])`, ctx.self ? [workerIds, cls.center_id] : [workerIds]);
        if (workers.length !== workerIds.length) throw new Refuse('找不到這位工作者。');
        const byId = new Map(workers.map(worker => [Number(worker.id), worker]));
        const ordered = workerIds.map(id => byId.get(id));
        const otherCenter = ordered.find(worker => worker.in_other_center);
        if (otherCenter) throw new Refuse(`${otherCenter.name}正在其他訓練中心的班別受訓，不可報名到這個中心。`, 403);
        const existingRows = await run('SELECT worker_id FROM hr_tc_enrollments WHERE class_id=$1 AND worker_id = ANY($2::bigint[])', [cls.id, workerIds]);
        const already = new Set(existingRows.map(row => Number(row.worker_id)));
        const fresh = ordered.filter(worker => !already.has(Number(worker.id)));
        if (cls.capacity) {
          const used = (await run('SELECT COUNT(*)::int AS n FROM hr_tc_enrollments WHERE class_id=$1', [cls.id]))[0];
          if (used.n + fresh.length > cls.capacity) {
            throw new Refuse(`這個班別名額不足（剩 ${Math.max(cls.capacity - used.n, 0)} 個名額，本次報名 ${fresh.length} 位），整批未報名。`, 409);
          }
        }
        for (const worker of fresh) {
          const saved = (await run('INSERT INTO hr_tc_enrollments(class_id, worker_id) VALUES($1,$2) ON CONFLICT(class_id, worker_id) DO NOTHING RETURNING id', [cls.id, worker.id]))[0];
          if (saved) enrolledRows.push({ id: saved.id, worker });
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
      for (const { id, worker } of enrolledRows) {
        const missingList = worker.missing_documents || [];
        const noticeText = missingList.length > 0 ? `已將${worker.name}報名到${cls.name}班（注意：該學員目前尚缺以下必要文件：${missingList.join('、')}）` : `將${worker.name}報名到${cls.name}班`;
        await record(ctx, { centerId: cls.center_id, action: 'enroll', resource: 'enrollment', id, name: worker.name, detail: `${cls.name}${missingList.length ? ` (缺: ${missingList.join(', ')})` : ''}`, phrase: noticeText });
        await notifyWorkerEnrolled({ classId: cls.id, workerId: worker.id }).catch(error => console.error('hr_tc_enroll_notice_failed', error?.message || 'Error'));
      }
      const missingByWorker = enrolledRows.map(({ worker }) => ({ workerId: Number(worker.id), workerName: worker.name, missingDocuments: worker.missing_documents || [] }));
      return NextResponse.json({ ok: true, id: enrolledRows[0]?.id || null, ids: enrolledRows.map(row => row.id),
        enrolled: enrolledRows.map(({ id, worker }) => ({ id, workerId: Number(worker.id), workerName: worker.name })),
        missingDocuments: missingByWorker[0]?.missingDocuments || [], missingByWorker });
    }
    if (resource === 'batch-student') return await updateBatchStudent(ctx, body);
    if (resource === 'certification-record') return await correctCertificationRecord(ctx, body);
    if (resource === 'completion-override') return await saveCompletionOverride(ctx, body);
    if (resource === 'attendance') return await saveAttendance(ctx, body);
    if (resource === 'attendance-confirm') return await decideAttendanceConfirmations(ctx, body);
    if (resource === 'completion-certificate') return await issueCompletionCertificate(ctx, body);
    if (resource === 'completion-certificates-batch' || resource === 'completion-certificates-bulk') return await issueCompletionCertificatesForClass(ctx, body);
    if (resource === 'payment-report-decision') return await decidePaymentReport(ctx, body);
    if (resource === 'enrollment-request-decision') return await decideEnrollmentRequest(ctx, body);
    if (resource === 'enrollment-payment-bulk') return await bulkRecordPayment(ctx, body);
    if (resource === 'batch-results') return await saveBatchResults(ctx, body);
    if (!TABLES[resource]) throw new Refuse('不支援的項目。');
    let centerId;
    let studentIds = null;
    if (resource === 'batch') {
      const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [validId(body.classId) ? body.classId : 0]);
      if (!cls) throw new Refuse('請選擇班別。');
      scope(ctx, cls.center_id);
      centerId = cls.center_id;
      studentIds = await validateStudentIds(body, cls.id);
    } else centerId = (await requireCenter(ctx.self ? ctx.centerId : body.centerId)).id;
    const fields = await buildRecord(resource, body, centerId, null);
    const parent = resource === 'batch' ? { class_id: Number(body.classId) } : { center_id: centerId };
    const all = { ...parent, ...fields };
    const keys = Object.keys(all);
    const created = await one(`INSERT INTO ${TABLES[resource]}(${keys.join(',')}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map(key => all[key]));
    if (resource === 'batch' && studentIds !== null) await saveBatchRoster(created.id, studentIds);
    else if (resource === 'batch') {
      await pool.query('UPDATE hr_tc_batches SET student_count=(SELECT COUNT(*)::int FROM hr_tc_enrollments WHERE class_id=$2) WHERE id=$1',
        [created.id, created.class_id]);
    }
    const center = await one("SELECT display_name FROM hr_members WHERE id=$1", [centerId]);
    await audit(ctx, centerId, 'create', resource, created, `新增了${center?.display_name || ''}的${nameOf(resource, created)}${LABELS[resource]}`);
    if (resource === 'batch' && created.status === 'issued') {
      await notifyBatchIssued({ batchId: created.id }).catch(error => console.error('hr_tc_batch_notice_failed', error?.message || 'Error'));
    }
    if (resource === 'batch') {
      const batch = await one('SELECT * FROM hr_tc_batches WHERE id=$1', [created.id]);
      await afterBatchProgress(batch, { notify: true });
    }
    return NextResponse.json({ ok: true, id: created.id });
  } catch (error) { return friendly(error); }
}

// 記錄或撤銷某位學員的學費收費；沒收到錢（未收費）的學員不能進入學習頁。
// 第 4 項：訓練中心可記錄自己班級學員的收費（驗 center_id 歸屬、記操作紀錄）；
// 系統管理者可記錄所有中心；其他角色在 accessContext 就被擋下，不放寬。
async function updatePayment(ctx, body) {
  const row = await one(`SELECT e.id, e.class_id, e.worker_id, e.payment_status, cl.center_id, cl.name AS class_name, co.fee, co.currency, w.name AS worker_name
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id JOIN hr_workers w ON w.id=e.worker_id
    WHERE e.id=$1`, [validId(body.id) ? body.id : 0]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  scope(ctx, row.center_id); // 訓練中心只能記錄自己班級的收費，跨中心 403
  const today = new Date();
  const todayText = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const { fields, error, partial } = paymentFieldsOf(body, row, todayText);
  if (error) throw new Refuse(error);
  const keys = Object.keys(fields);
  // 中心記收費即處理掉學員的繳費回報（回報不再待確認）。
  await pool.query(`UPDATE hr_tc_enrollments SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')},
    payment_reported_at=NULL, payment_reported_amount=NULL, payment_reported_method='', payment_reported_note=''
    WHERE id=$1`, [row.id, ...keys.map(key => fields[key])]);
  const paid = fields.payment_status === 'paid';
  await record(ctx, { centerId: row.center_id, action: 'update', resource: 'enrollment-payment', id: row.id, name: row.worker_name, detail: row.class_name,
    phrase: paid ? `記錄${row.worker_name}在${row.class_name}班已收學費 ${fields.payment_currency} ${fields.amount_paid}`
      : partial ? `記錄${row.worker_name}在${row.class_name}班部分收費 ${fields.payment_currency} ${fields.amount_paid}（未滿課程費用，僅開預覽）`
      : `將${row.worker_name}在${row.class_name}班的學費改為未收費` });
  // 第 12 項繳費開通通知：只在未收費→已收費時通知學員與中心，重複儲存已收費不重發。
  if (paid && row.payment_status !== 'paid') {
    await notifyTuitionPaid({ workerId: row.worker_id, workerName: row.worker_name, centerId: row.center_id,
      className: row.class_name, amount: `${fields.payment_currency} ${fields.amount_paid}` })
      .catch(error => console.error('hr_tc_paid_notice_failed', error?.message || 'Error'));
  }
  return NextResponse.json({ ok: true, paymentStatus: fields.payment_status, partial: Boolean(partial) });
}

// 中心繳費方式設定：中心自己（或系統管理者代入）填自由文字，催繳通知與學員端未繳提示帶入；
// 清空＝未設定，文案回到「請聯絡訓練中心」。內容本身不寫進操作紀錄（可能是帳號，只記有更新／清除）。
async function updateCenterPaymentInstructions(ctx, body) {
  const center = await requireCenter(ctx.self ? ctx.centerId : body.centerId);
  const paymentInstructions = normalizePaymentInstructions(body.paymentInstructions);
  const saved = await one(`INSERT INTO hr_training_centers(id, name, owner_member_id, payment_instructions)
      VALUES($1,$2,$1,$3)
      ON CONFLICT(id) DO UPDATE SET payment_instructions=EXCLUDED.payment_instructions, updated_at=NOW()
      RETURNING payment_instructions`, [center.id, center.display_name, paymentInstructions]);
  await record(ctx, { centerId: center.id, action: 'update', resource: 'center-settings', id: center.id, name: center.display_name,
    phrase: paymentInstructions
      ? `更新了${center.display_name}的繳費方式（學費催繳通知會帶入）`
      : `清除了${center.display_name}的繳費方式（學費催繳通知改為請學員聯絡中心）` });
  return NextResponse.json({ ok: true, paymentInstructions: saved.payment_instructions });
}

export async function PATCH(request) {
  if (!requestIsSameOrigin(request)) return fail('Invalid request origin', 403);
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  let body;
  try { body = await request.json(); } catch { return fail('資料格式不正確。'); }
  const resource = body?.resource;
  try {
    await ensureTrainingCenterSchema();
    // 學費收費紀錄：系統管理者，或訓練中心記錄自己班級學員的收費。
    if (resource === 'enrollment-payment') return await updatePayment(ctx, body);
    // 中心繳費方式：訓練中心只能改自己中心（self 時 centerId 固定），系統管理者可代入任一中心。
    if (resource === 'center-payment-instructions') return await updateCenterPaymentInstructions(ctx, body);
    if (resource === 'batch-student') return await updateBatchStudent(ctx, body);
    if (resource === 'certification-record') return await correctCertificationRecord(ctx, body);
    if (resource === 'completion-override') return await saveCompletionOverride(ctx, body);
    if (!TABLES[resource]) throw new Refuse('不支援的項目。');
    if (!validId(body.id)) throw new Refuse('資料編號不正確。');
    const existing = await one(`SELECT * FROM ${TABLES[resource]} WHERE id=$1`, [body.id]);
    if (!existing) throw new Refuse('找不到這筆資料。', 404);
    const centerId = resource === 'batch' ? (await one('SELECT center_id FROM hr_tc_classes WHERE id=$1', [existing.class_id])).center_id : existing.center_id;
    scope(ctx, centerId);
    // 只切換啟用狀態（證照、老師、課程）。
    const record = body.toggleActive && ['certification', 'teacher', 'course'].includes(resource)
      ? { active: !existing.active }
      : await buildRecord(resource, body, centerId, existing);
    if (resource === 'course' && record.certification_id && Number(record.certification_id) !== Number(existing.certification_id)) {
      const used = await one('SELECT 1 FROM hr_tc_classes WHERE course_id=$1', [existing.id]);
      if (used) throw new Refuse('這門課程已有班別，無法更換證照。');
    }
    // 批次班別建立後不可更改（第二輪第 6 項）：以前畫面可選別班但 PATCH 不寫 class_id，
    // 是假編輯；現在畫面鎖唯讀，後端也明確拒絕改班別。
    if (resource === 'batch' && body.classId !== undefined && Number(body.classId) !== Number(existing.class_id)) {
      throw new Refuse('證照批次的班別建立後不可更改；要辦其他班別請新增批次。', 409);
    }
    // 批次名單（第 8 項）：有帶 studentIds 才更新名單，並記下新增的學員（已發證批次新增名單要補推進＋通知）。
    let studentIds = null;
    let addedStudentIds = [];
    if (resource === 'batch' && body.studentIds !== undefined) {
      studentIds = await validateStudentIds(body, existing.class_id);
      const before = new Set((await query('SELECT worker_id FROM hr_tc_batch_students WHERE batch_id=$1', [existing.id])).map(row => Number(row.worker_id)));
      addedStudentIds = studentIds.filter(id => !before.has(id));
    }
    const keys = Object.keys(record);
    const updated = await one(`UPDATE ${TABLES[resource]} SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')}, updated_at=NOW() WHERE id=$1 RETURNING *`, [existing.id, ...keys.map(key => record[key])]);
    if (resource === 'batch' && studentIds !== null) await saveBatchRoster(updated.id, studentIds);
    const label = LABELS[resource], n = nameOf(resource, updated);
    if (body.toggleActive) await audit(ctx, centerId, updated.active ? 'activate' : 'deactivate', resource, updated, `${updated.active ? '啟用' : '停用'}了${n}${label}`);
    else if (resource === 'batch') await audit(ctx, centerId, 'status', resource, updated, `將證照批次 ${n} 的狀態設為${BATCH_STATUS_NAMES[updated.status]}`, updated.status);
    else await audit(ctx, centerId, 'update', resource, updated, `編輯了${n}${label}的資料`);
    // 第 12 項：班別日期真的改了才通知學員與中心；批次轉為已發證才通知（重複儲存不重發）。
    if (resource === 'class' && !body.toggleActive) {
      const changes = ['training_start_date', 'training_end_date', 'exam_date', 'certificate_issue_date']
        .map(field => ({ field, from: fmtDate(existing[field]) || '', to: fmtDate(updated[field]) || '' }))
        .filter(change => String(change.from).slice(0, 10) !== String(change.to).slice(0, 10))
        .map(change => ({ ...change, from: String(change.from).slice(0, 10), to: String(change.to).slice(0, 10) }));
      if (changes.length) await notifyClassDatesChanged({ classId: updated.id, changes })
        .catch(error => console.error('hr_tc_class_dates_notice_failed', error?.message || 'Error'));
      // 結訓日延後通知菲律賓仲介（雇主摘要）（第二輪第 12 項）：只在結訓日真的往後延時，
      // ref 帶新日期，同一延後只通知一次（agency alert log 節流）。
      const delayed = changes.find(change => change.field === 'training_end_date' && change.from && change.to && change.to > change.from);
      if (delayed) {
        const workerIds = await enrolledWorkerIds(updated.id);
        await notifyTcAgencyAlert({
          kind: 'class_delayed', ref: `class:${updated.id}:end:${delayed.to}`, workerIds,
          className: updated.name, detail: `結訓日：${delayed.from} → ${delayed.to}`, cooldownDays: 3650,
        }).catch(error => console.error('hr_tc_class_delayed_alert_failed', error?.message || 'Error'));
      }
    }
    if (resource === 'batch' && existing.status !== 'issued' && updated.status === 'issued') {
      await notifyBatchIssued({ batchId: updated.id }).catch(error => console.error('hr_tc_batch_notice_failed', error?.message || 'Error'));
    }
    if (resource === 'batch') {
      const batch = await one('SELECT * FROM hr_tc_batches WHERE id=$1', [updated.id]);
      // 狀態變更、名單增減都要同步個人紀錄（退回／移除名單跟著退）；通知只在轉已發證或新增名單時。
      if (existing.status !== batch.status) await afterBatchProgress(batch, { notify: true });
      else if (addedStudentIds.length) await afterBatchProgress(batch, { notify: true });
      else await afterBatchProgress(batch);
      // 批次由已發證退回＝取證撤銷，通知菲律賓仲介（雇主摘要）（第二輪第 12 項）。
      if (existing.status === 'issued' && batch.status !== 'issued') {
        const audience = await batchAudience(batch);
        await notifyTcAgencyAlert({
          kind: 'cert_revoked', ref: `batch:${batch.id}:retreat:${batch.status}:${batch.updated_at}`,
          workerIds: audience.workerIds, className: audience.class_name,
          detail: `證照批次 ${batch.batch_no} 已由「已發證」退回`, cooldownDays: 3650,
        }).catch(error => console.error('hr_tc_batch_retreat_alert_failed', error?.message || 'Error'));
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) { return friendly(error); }
}

export async function DELETE(request) {
  if (!requestIsSameOrigin(request)) return fail('Invalid request origin', 403);
  const ctx = await accessContext();
  if (ctx.error) return ctx.error;
  const url = new URL(request.url);
  const resource = url.searchParams.get('resource');
  const id = url.searchParams.get('id');
  try {
    await ensureTrainingCenterSchema();
    if (!validId(id)) throw new Refuse('資料編號不正確。');
    if (resource === 'teacher-certification') {
      const row = await one(`SELECT tc.id, tc.teacher_id, tc.certification_id, t.center_id, t.name AS teacher_name, c.name AS certification_name
        FROM hr_tc_teacher_certifications tc JOIN hr_tc_teachers t ON t.id=tc.teacher_id JOIN hr_tc_certifications c ON c.id=tc.certification_id WHERE tc.id=$1`, [id]);
      if (!row) throw new Refuse('找不到這筆持證紀錄。', 404);
      scope(ctx, row.center_id);
      const inUse = await one('SELECT name FROM hr_tc_classes WHERE teacher_id=$1 AND certification_id=$2 LIMIT 1', [row.teacher_id, row.certification_id]);
      if (inUse) throw new Refuse(`${row.teacher_name}老師仍是「${inUse.name}」班的授課老師，請先更換授課老師後再移除證照。`, 409);
      await pool.query('DELETE FROM hr_tc_teacher_certifications WHERE id=$1', [id]);
      await record(ctx, { centerId: row.center_id, action: 'delete', resource: 'teacher-certification', id: row.id, name: row.teacher_name, detail: row.certification_name,
        phrase: `移除了${row.teacher_name}老師的${row.certification_name}證照` });
      return NextResponse.json({ ok: true });
    }
    if (resource === 'enrollment') {
      const row = await one(`SELECT e.id, e.worker_id, cl.center_id, cl.name AS class_name, w.name AS worker_name FROM hr_tc_enrollments e
        JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id WHERE e.id=$1`, [id]);
      if (!row) throw new Refuse('找不到這筆報名。', 404);
      scope(ctx, row.center_id);
      await pool.query('DELETE FROM hr_tc_enrollments WHERE id=$1', [id]);
      await record(ctx, { centerId: row.center_id, action: 'unenroll', resource: 'enrollment', id: row.id, name: row.worker_name, detail: row.class_name, phrase: `取消${row.worker_name}在${row.class_name}班的報名` });
      await notifyEnrollmentCancelled({ workerId: row.worker_id, workerName: row.worker_name, centerId: row.center_id, className: row.class_name })
        .catch(error => console.error('hr_tc_unenroll_notice_failed', error?.message || 'Error'));
      return NextResponse.json({ ok: true });
    }
    if (resource === 'completion-override') {
      const row = await one(`SELECT e.id, cl.center_id, cl.name AS class_name, w.name AS worker_name FROM hr_tc_enrollments e
        JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id WHERE e.id=$1`, [id]);
      if (!row) throw new Refuse('找不到這筆報名。', 404);
      scope(ctx, row.center_id);
      await pool.query('DELETE FROM hr_tc_completion_overrides WHERE enrollment_id=$1', [row.id]);
      await record(ctx, { centerId: row.center_id, action: 'delete', resource: 'completion-override', id: row.id, name: row.worker_name,
        detail: row.class_name, phrase: `取消${row.worker_name}（${row.class_name}）的結訓證據確認放行` });
      return NextResponse.json({ ok: true });
    }
    // 清除某班某日的整日點名（第 16 項，點錯日期時用）：?resource=attendance&id=班別id&date=YYYY-MM-DD。
    if (resource === 'attendance') {
      const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [id]);
      if (!cls) throw new Refuse('找不到這個班別。', 404);
      scope(ctx, cls.center_id);
      const date = dateOf(url.searchParams.get('date'));
      if (!date) throw new Refuse('點名日期格式不正確。');
      const removed = await pool.query('DELETE FROM hr_tc_attendance WHERE class_id=$1 AND session_date=$2', [cls.id, date]);
      await record(ctx, { centerId: cls.center_id, action: 'delete', resource: 'attendance', id: cls.id, name: cls.name,
        detail: date, phrase: `清除了${cls.name}班 ${date} 的出席紀錄（${removed.rowCount} 筆）` });
      return NextResponse.json({ ok: true, removed: removed.rowCount });
    }
    if (!TABLES[resource]) throw new Refuse('不支援的項目。');
    const existing = await one(`SELECT * FROM ${TABLES[resource]} WHERE id=$1`, [id]);
    if (!existing) throw new Refuse('找不到這筆資料。', 404);
    const centerId = resource === 'batch' ? (await one('SELECT center_id FROM hr_tc_classes WHERE id=$1', [existing.class_id]))?.center_id : existing.center_id;
    scope(ctx, centerId);
    // 刪除批次：未更正過的個人紀錄標為 revoked（狀態可退、紀錄保留），投影後案件／訓練狀態跟著退。
    let batchWorkerIds = [];
    if (resource === 'batch') {
      const revoked = await query(`UPDATE hr_tc_certification_records
        SET status='revoked', correction_note=CASE WHEN correction_note='' THEN '批次刪除' ELSE correction_note END, updated_at=NOW()
        WHERE batch_id=$1 AND corrected_at IS NULL AND status<>'revoked' RETURNING worker_id`, [id]);
      batchWorkerIds = revoked.map(row => Number(row.worker_id));
    }
    await pool.query(`DELETE FROM ${TABLES[resource]} WHERE id=$1`, [id]);
    await audit(ctx, centerId, 'delete', resource, existing, `刪除了${nameOf(resource, existing)}${LABELS[resource]}`);
    for (const workerId of batchWorkerIds) await reprojectWorkerCertification(workerId);
    // 刪除批次使取證撤銷時通知菲律賓仲介（雇主摘要）（第二輪第 12 項）。
    if (resource === 'batch' && batchWorkerIds.length) {
      await notifyTcAgencyAlert({
        kind: 'cert_revoked', ref: `batch:${id}:deleted`, workerIds: batchWorkerIds,
        detail: `證照批次 ${existing.batch_no} 已刪除，取證紀錄已撤銷`, cooldownDays: 3650,
      }).catch(error => console.error('hr_tc_batch_delete_alert_failed', error?.message || 'Error'));
    }
    return NextResponse.json({ ok: true });
  } catch (error) { return friendly(error); }
}

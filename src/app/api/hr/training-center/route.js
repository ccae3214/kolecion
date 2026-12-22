import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { trainingCenterIdOf } from '@/lib/hr-training-center-scope';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { entryGateClosedSql } from '@/lib/hr-requirements';
import { recordAdminAction } from '@/lib/hr-audit';
import { recordTrainingCenterAction } from '@/lib/hr-tc-audit';
import { notifyWorkerEnrolled } from '@/lib/hr-member-notices';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { orderTrainingCenters } from '@/lib/hr-training-center-order';
import { paymentFieldsOf } from '@/lib/hr-tc-payment';
import { DEFAULT_COURSES, importDefaultCourse } from '@/lib/hr-tc-default-courses';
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

// 可報名的工人：不限制文件是否備齊，只要有建立工人資料即可報名；但在加入或報名時會提示缺少的必要文件。
const ELIGIBLE_WORKERS_SQL = `SELECT w.id, w.name FROM hr_workers w
  ORDER BY w.name, w.id`;

// 工人必須報名了該單元所屬課程的班別，才算這個課程的學員（取消報名後就不再顯示學習紀錄）。
const enrolledInCourseSql = alias => `EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=${alias}.worker_id AND cl.course_id=u.course_id)`;

const one = async (sql, params) => (await query(sql, params))[0] || null;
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
    const centers = ctx.self
      ? await query("SELECT id, display_name, email, active FROM hr_members WHERE id=$1 AND role='training_center'", [ctx.centerId])
      : orderTrainingCenters(await query("SELECT id, display_name, email, active FROM hr_members WHERE role='training_center' AND training_center_id IS NULL ORDER BY active DESC, display_name, id"));
    const requested = ctx.self ? ctx.centerId : new URL(request.url).searchParams.get('centerId');
    const center = centers.find(item => String(item.id) === String(requested)) || centers.find(item => item.active) || centers[0] || null;
    if (!center) return NextResponse.json({ centers, center: null });
    const [certifications, teachers, holdings, courses, units, classes, batches, enrollments, students, progress, quizzes, flashcards, activity] = await Promise.all([
      query('SELECT * FROM hr_tc_certifications WHERE center_id=$1 ORDER BY active DESC, name', [center.id]),
      query('SELECT * FROM hr_tc_teachers WHERE center_id=$1 ORDER BY active DESC, name', [center.id]),
      query(`SELECT tc.*, c.name AS certification_name FROM hr_tc_teacher_certifications tc
             JOIN hr_tc_teachers t ON t.id=tc.teacher_id JOIN hr_tc_certifications c ON c.id=tc.certification_id
             WHERE t.center_id=$1 ORDER BY c.name`, [center.id]),
      query(`SELECT co.*, c.name AS certification_name FROM hr_tc_courses co JOIN hr_tc_certifications c ON c.id=co.certification_id
             WHERE co.center_id=$1 ORDER BY co.active DESC, c.name, co.name`, [center.id]),
      query('SELECT * FROM hr_tc_course_units WHERE center_id=$1 ORDER BY course_id, position, id', [center.id]),
      query(`SELECT cl.*, c.name AS certification_name, co.name AS course_name, t.name AS teacher_name
             FROM hr_tc_classes cl JOIN hr_tc_certifications c ON c.id=cl.certification_id JOIN hr_tc_courses co ON co.id=cl.course_id
             LEFT JOIN hr_tc_teachers t ON t.id=cl.teacher_id
             WHERE cl.center_id=$1 ORDER BY cl.training_start_date DESC, cl.id DESC`, [center.id]),
      query(`SELECT b.*, cl.name AS class_name FROM hr_tc_batches b JOIN hr_tc_classes cl ON cl.id=b.class_id
             WHERE cl.center_id=$1 ORDER BY b.applied_date DESC NULLS LAST, b.id DESC`, [center.id]),
      query(`SELECT e.id, e.class_id, e.worker_id, w.name AS worker_name, e.payment_status, e.amount_paid, e.payment_currency,
               to_char(e.paid_date,'YYYY-MM-DD') AS paid_date, e.payment_method, e.payment_note FROM hr_tc_enrollments e
             JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id
             WHERE cl.center_id=$1 ORDER BY w.name, e.id`, [center.id]),
      query(ELIGIBLE_WORKERS_SQL),
      // 學員的學習進度與小測驗成績：只回傳「已報名這門課程班別」的工人，且單元屬於這個訓練中心。
      query(`SELECT p.worker_id, p.unit_id, p.completed_at FROM hr_tc_unit_progress p JOIN hr_tc_course_units u ON u.id=p.unit_id
             WHERE u.center_id=$1 AND ${enrolledInCourseSql('p')}`, [center.id]),
      query(`SELECT q.worker_id, q.unit_id, COUNT(*)::int AS attempts, MAX(q.percent)::int AS best_percent, BOOL_OR(q.passed) AS passed,
               (ARRAY_AGG(q.percent ORDER BY q.created_at DESC, q.id DESC))[1] AS last_percent,
               (ARRAY_AGG(q.correct ORDER BY q.created_at DESC, q.id DESC))[1] AS last_correct,
               (ARRAY_AGG(q.total ORDER BY q.created_at DESC, q.id DESC))[1] AS last_total,
               MAX(q.created_at) AS last_at
             FROM hr_tc_quiz_results q JOIN hr_tc_course_units u ON u.id=q.unit_id
             WHERE u.center_id=$1 AND ${enrolledInCourseSql('q')}
             GROUP BY q.worker_id, q.unit_id`, [center.id]),
      query(`SELECT f.worker_id, COUNT(*) FILTER (WHERE f.status='known')::int AS known,
               COUNT(*) FILTER (WHERE f.next_review_at IS NOT NULL AND f.next_review_at <= NOW())::int AS due,
               MAX(f.updated_at) AS last_at FROM hr_flashcard_progress f
             WHERE EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=f.worker_id AND cl.center_id=$1)
             GROUP BY f.worker_id`, [center.id]),
      query(`SELECT a.worker_id, a.activity_date::text AS d, a.updated_at, a.kind, a.last_unit_id FROM hr_learning_activity a
             WHERE EXISTS(SELECT 1 FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id WHERE e.worker_id=a.worker_id AND cl.center_id=$1)`, [center.id]),
    ]);
    return NextResponse.json({
      centers, center, certifications, teachers, courses, units, enrollments, students, progress, quizzes, flashcards, activity,
      holdings: withDates(holdings, ['issued_date', 'expires_date']),
      classes: withDates(classes, ['training_start_date', 'training_end_date', 'exam_date', 'certificate_issue_date']),
      batches: withDates(batches, ['applied_date']),
    });
  } catch (error) {
    console.error('hr_training_center_read_failed', error?.name || 'Error');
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
    if (!(await owned('hr_tc_certifications', body.certificationId, centerId))) throw new Refuse('請選擇這個訓練中心的證照。');
    const hours = intOf(body.hours, 10000);
    if (hours === undefined) throw new Refuse('課程時數必須是 0 以上的整數。');
    // 沒帶費用欄位的舊呼叫端更新課程時，保留原本的費用與幣別。
    const keepFee = body.fee === undefined && existing;
    const fee = keepFee ? (existing.fee == null ? null : Number(existing.fee)) : moneyOf(body.fee);
    if (fee === undefined) throw new Refuse('課程費用必須是 0 以上的數字。');
    const currency = body.currency === undefined && existing ? existing.currency : CURRENCIES.has(body.currency) ? body.currency : 'PHP';
    return { name, certification_id: Number(body.certificationId), hours, fee, currency, description: clean(body.description, 500), active: body.active === false ? false : true };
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
    const certificationId = course.certification_id; // 班別的證照依課程而定，確保「依照證照」開班。
    let teacherId = null;
    if (body.teacherId !== undefined && body.teacherId !== null && body.teacherId !== '') {
      const teacher = await owned('hr_tc_teachers', body.teacherId, centerId);
      if (!teacher) throw new Refuse('請選擇這個訓練中心的老師。');
      const holds = await one('SELECT 1 FROM hr_tc_teacher_certifications WHERE teacher_id=$1 AND certification_id=$2', [teacher.id, certificationId]);
      if (!holds) throw new Refuse(`${teacher.name}老師尚未持有這門課程的證照，請先到「老師」登記。`);
      teacherId = teacher.id;
    }
    const start = dateOf(body.trainingStartDate), end = dateOf(body.trainingEndDate);
    const exam = dateOf(body.examDate), issue = dateOf(body.certificateIssueDate);
    if (!start || !end) throw new Refuse('請輸入正確的訓練開始與結束日期。');
    if (exam === undefined || issue === undefined) throw new Refuse('考證日期或取證日期格式不正確。');
    if (end < start) throw new Refuse('訓練結束日期不可早於開始日期。');
    if (exam && exam < start) throw new Refuse('考證日期不可早於訓練開始日期。');
    if (issue && !exam) throw new Refuse('請先安排考證日期，再填寫取證日期。');
    if (issue && exam && issue < exam) throw new Refuse('取證日期不可早於考證日期。');
    const capacity = intOf(body.capacity, 10000);
    if (capacity === undefined) throw new Refuse('招生人數必須是 0 以上的整數。');
    return { name, certification_id: certificationId, course_id: course.id, teacher_id: teacherId, training_start_date: start, training_end_date: end,
      exam_date: exam, exam_location: clean(body.examLocation, 200), certificate_issue_date: issue, capacity, note: clean(body.note, 500) };
  }
  if (resource === 'batch') {
    const batchNo = clean(body.batchNo, 60);
    if (!batchNo) throw new Refuse('請輸入批次編號或名稱。');
    const applied = dateOf(body.appliedDate);
    if (applied === undefined) throw new Refuse('辦理日期格式不正確。');
    const count = intOf(body.studentCount, 10000);
    if (count === undefined) throw new Refuse('人數必須是 0 以上的整數。');
    const status = BATCH_STATUSES.has(body.status) ? body.status : 'preparing';
    return { batch_no: batchNo, applied_date: applied, student_count: count, status, note: clean(body.note, 500) };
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
const ADMIN_LOG_ACTIONS = { create: '新增', update: '編輯', status: '更新', activate: '啟用', deactivate: '停用', delete: '刪除', register: '更新', enroll: '新增', unenroll: '刪除' };
async function record(ctx, { centerId, action, resource, id, name, phrase, detail = '' }) {
  if (!ctx.self) await recordAdminAction({ principal: ctx.principal, session: ctx.session, action: ADMIN_LOG_ACTIONS[action], type: `training-${resource}`, id, name, phrase });
  await recordTrainingCenterAction({ ctx, centerId, action, type: resource, id, name, phrase, detail });
}
const audit = (ctx, centerId, action, resource, row, phrase, detail = '') => record(ctx, { centerId, action, resource, id: row?.id, name: nameOf(resource, row || {}), phrase, detail });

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
      const issued = dateOf(body.issuedDate), expires = dateOf(body.expiresDate);
      if (issued === undefined || expires === undefined) throw new Refuse('發證日期或有效期限格式不正確。');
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
    if (resource === 'enrollment') {
      const cls = await one('SELECT id, center_id, name, capacity FROM hr_tc_classes WHERE id=$1', [validId(body.classId) ? body.classId : 0]);
      if (!cls) throw new Refuse('請選擇班別。');
      scope(ctx, cls.center_id);
      if (!validId(body.workerId)) throw new Refuse('請選擇工作者。');
      const worker = (await query('SELECT id, name FROM hr_workers WHERE id=$1', [body.workerId]))[0];
      if (!worker) throw new Refuse('找不到這位工作者。');
      const missingDocs = await query("SELECT name FROM hr_worker_documents WHERE worker_id=$1 AND required AND applicable AND status<>'approved'", [worker.id]);
      const missingList = missingDocs.map(row => row.name);
      if (cls.capacity) {
        const used = await one('SELECT COUNT(*)::int AS n FROM hr_tc_enrollments WHERE class_id=$1', [cls.id]);
        if (used.n >= cls.capacity) throw new Refuse('這個班別已額滿。', 409);
      }
      const saved = await one('INSERT INTO hr_tc_enrollments(class_id, worker_id) VALUES($1,$2) ON CONFLICT(class_id, worker_id) DO NOTHING RETURNING id', [cls.id, worker.id]);
      const noticeText = missingList.length > 0 ? `已將${worker.name}報名到${cls.name}班（注意：該學員目前尚缺以下必要文件：${missingList.join('、')}）` : `將${worker.name}報名到${cls.name}班`;
      if (saved) await record(ctx, { centerId: cls.center_id, action: 'enroll', resource: 'enrollment', id: saved.id, name: worker.name, detail: `${cls.name}${missingList.length ? ` (缺: ${missingList.join(', ')})` : ''}`, phrase: noticeText });
      if (saved) await notifyWorkerEnrolled({ classId: cls.id, workerId: worker.id }).catch(error => console.error('hr_tc_enroll_notice_failed', error?.message || 'Error'));
      return NextResponse.json({ ok: true, id: saved?.id || null, missingDocuments: missingList });
    }
    if (!TABLES[resource]) throw new Refuse('不支援的項目。');
    let centerId;
    if (resource === 'batch') {
      const cls = await one('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [validId(body.classId) ? body.classId : 0]);
      if (!cls) throw new Refuse('請選擇班別。');
      scope(ctx, cls.center_id);
      centerId = cls.center_id;
    } else centerId = (await requireCenter(ctx.self ? ctx.centerId : body.centerId)).id;
    const fields = await buildRecord(resource, body, centerId, null);
    const parent = resource === 'batch' ? { class_id: Number(body.classId) } : { center_id: centerId };
    const all = { ...parent, ...fields };
    const keys = Object.keys(all);
    const created = await one(`INSERT INTO ${TABLES[resource]}(${keys.join(',')}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map(key => all[key]));
    const center = await one("SELECT display_name FROM hr_members WHERE id=$1", [centerId]);
    await audit(ctx, centerId, 'create', resource, created, `新增了${center?.display_name || ''}的${nameOf(resource, created)}${LABELS[resource]}`);
    return NextResponse.json({ ok: true, id: created.id });
  } catch (error) { return friendly(error); }
}

// 記錄或撤銷某位學員的學費收費；沒收到錢（未收費）的學員不能進入學習頁。
async function updatePayment(ctx, body) {
  if (ctx.self) throw new Refuse('只有系統管理者可以記錄學費收費。', 403);
  const row = await one(`SELECT e.id, e.class_id, cl.center_id, cl.name AS class_name, co.fee, co.currency, w.name AS worker_name
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_courses co ON co.id=cl.course_id JOIN hr_workers w ON w.id=e.worker_id
    WHERE e.id=$1`, [validId(body.id) ? body.id : 0]);
  if (!row) throw new Refuse('找不到這筆報名。', 404);
  const today = new Date();
  const todayText = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const { fields, error } = paymentFieldsOf(body, row, todayText);
  if (error) throw new Refuse(error);
  const keys = Object.keys(fields);
  await pool.query(`UPDATE hr_tc_enrollments SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')} WHERE id=$1`, [row.id, ...keys.map(key => fields[key])]);
  const paid = fields.payment_status === 'paid';
  await record(ctx, { centerId: row.center_id, action: 'update', resource: 'enrollment-payment', id: row.id, name: row.worker_name, detail: row.class_name,
    phrase: paid ? `記錄${row.worker_name}在${row.class_name}班已收學費 ${fields.payment_currency} ${fields.amount_paid}` : `將${row.worker_name}在${row.class_name}班的學費改為未收費` });
  return NextResponse.json({ ok: true });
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
    // 學費收費紀錄：只有 Kolecion 系統管理者可以記錄（訓練中心會員只能查看）。
    if (resource === 'enrollment-payment') return await updatePayment(ctx, body);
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
    const keys = Object.keys(record);
    const updated = await one(`UPDATE ${TABLES[resource]} SET ${keys.map((key, i) => `${key}=$${i + 2}`).join(',')}, updated_at=NOW() WHERE id=$1 RETURNING *`, [existing.id, ...keys.map(key => record[key])]);
    const label = LABELS[resource], n = nameOf(resource, updated);
    if (body.toggleActive) await audit(ctx, centerId, updated.active ? 'activate' : 'deactivate', resource, updated, `${updated.active ? '啟用' : '停用'}了${n}${label}`);
    else if (resource === 'batch') await audit(ctx, centerId, 'status', resource, updated, `將證照批次 ${n} 的狀態設為${BATCH_STATUS_NAMES[updated.status]}`, updated.status);
    else await audit(ctx, centerId, 'update', resource, updated, `編輯了${n}${label}的資料`);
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
      const row = await one(`SELECT e.id, cl.center_id, cl.name AS class_name, w.name AS worker_name FROM hr_tc_enrollments e
        JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_workers w ON w.id=e.worker_id WHERE e.id=$1`, [id]);
      if (!row) throw new Refuse('找不到這筆報名。', 404);
      scope(ctx, row.center_id);
      await pool.query('DELETE FROM hr_tc_enrollments WHERE id=$1', [id]);
      await record(ctx, { centerId: row.center_id, action: 'unenroll', resource: 'enrollment', id: row.id, name: row.worker_name, detail: row.class_name, phrase: `取消${row.worker_name}在${row.class_name}班的報名` });
      return NextResponse.json({ ok: true });
    }
    if (!TABLES[resource]) throw new Refuse('不支援的項目。');
    const existing = await one(`SELECT * FROM ${TABLES[resource]} WHERE id=$1`, [id]);
    if (!existing) throw new Refuse('找不到這筆資料。', 404);
    const centerId = resource === 'batch' ? (await one('SELECT center_id FROM hr_tc_classes WHERE id=$1', [existing.class_id]))?.center_id : existing.center_id;
    scope(ctx, centerId);
    await pool.query(`DELETE FROM ${TABLES[resource]} WHERE id=$1`, [id]);
    await audit(ctx, centerId, 'delete', resource, existing, `刪除了${nameOf(resource, existing)}${LABELS[resource]}`);
    return NextResponse.json({ ok: true });
  } catch (error) { return friendly(error); }
}

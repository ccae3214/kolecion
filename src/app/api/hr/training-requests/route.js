import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { paymentReportFieldsOf, isPaid } from '@/lib/hr-tc-payment';
import { notifyTcPaymentReported, notifyTcEnrollmentRequest } from '@/lib/hr-member-notices';
import { formatMoney } from '@/lib/hr-money';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 學員自助閉環（第二輪第 9 項）：「我已繳費」回報與「我想報名／候補」意願。
// 只有工作者本人可用、只動自己的資料；回報不開通課程、意願不是報名，
// 都要訓練中心在工作區核准才生效（核准走 /api/hr/training-center）。

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const fail = (message, status = 400) => NextResponse.json({ error: message }, { status });
const clean = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';

async function workerContext() {
  const session = await auth();
  if (!session?.user) return { error: fail('Authentication required', 401) };
  const principal = await getHrPrincipal(session);
  if (principal?.role === 'worker' && principal.worker_id) return { workerId: principal.worker_id, principal };
  return { error: fail('僅工作者本人可使用。', 403) };
}

// 可表達意願的班別：未結訓太久的班（結訓後 30 天內仍可候補下一期由中心判斷）、
// 課程啟用中、自己尚未報名。只回班別／中心／課程／日期／名額，不回其他學員資料。
export async function GET() {
  const ctx = await workerContext();
  if (ctx.error) return ctx.error;
  try {
    await ensureTrainingCenterSchema();
    const [classes, requests] = await Promise.all([
      query(`SELECT cl.id, cl.name AS class_name, cl.center_id, ctr.display_name AS center_name,
          cert.name AS certification_name, co.name AS course_name, co.fee, co.currency, cl.capacity,
          to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date,
          to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
          (SELECT COUNT(*)::int FROM hr_tc_enrollments e WHERE e.class_id=cl.id) AS enrolled_count
        FROM hr_tc_classes cl
        JOIN hr_tc_courses co ON co.id=cl.course_id AND co.active
        JOIN hr_tc_certifications cert ON cert.id=cl.certification_id
        JOIN hr_members ctr ON ctr.id=cl.center_id
        WHERE cl.training_end_date >= CURRENT_DATE - 30
          AND NOT EXISTS(SELECT 1 FROM hr_tc_enrollments e WHERE e.class_id=cl.id AND e.worker_id=$1)
        ORDER BY cl.training_start_date, cl.id LIMIT 100`, [ctx.workerId]),
      query(`SELECT r.id, r.class_id, cl.name AS class_name, r.kind, r.status, r.created_at
        FROM hr_tc_enrollment_requests r JOIN hr_tc_classes cl ON cl.id=r.class_id
        WHERE r.worker_id=$1 ORDER BY r.created_at DESC, r.id DESC LIMIT 20`, [ctx.workerId]),
    ]);
    return NextResponse.json({
      classes: classes.map(row => ({ ...row, full: Boolean(row.capacity) && row.enrolled_count >= row.capacity })),
      requests,
    });
  } catch (error) {
    console.error('hr_training_requests_read_failed', error?.code || error?.name || 'Error');
    return fail('無法讀取可報名班別，請稍後再試。', 500);
  }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return fail('Invalid request origin', 403);
  const ctx = await workerContext();
  if (ctx.error) return ctx.error;
  let body;
  try { body = await request.json(); } catch { return fail('資料格式不正確。'); }
  try {
    await ensureTrainingCenterSchema();
    if (body?.action === 'payment-report') return await reportPayment(ctx, body);
    if (body?.action === 'enrollment-request') return await requestEnrollment(ctx, body);
    if (body?.action === 'cancel-enrollment-request') return await cancelRequest(ctx, body);
    return fail('不支援的操作。');
  } catch (error) {
    console.error('hr_training_requests_write_failed', error?.code || error?.name || 'Error');
    return fail('送出失敗，請稍後再試。', 500);
  }
}

// 「我已繳費」：只寫回報欄位並通知中心待確認，不改 payment_status（不自行開通）。
async function reportPayment(ctx, body) {
  const row = (await query(`SELECT e.id, e.payment_status, e.payment_reported_at, cl.center_id,
      cl.name AS class_name, co.currency, w.name AS worker_name
    FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
    JOIN hr_tc_courses co ON co.id=cl.course_id JOIN hr_workers w ON w.id=e.worker_id
    WHERE e.id=$1 AND e.worker_id=$2`, [validId(body.enrollmentId) ? body.enrollmentId : 0, ctx.workerId]))[0];
  if (!row) return fail('找不到你的這筆報名。', 404);
  if (isPaid(row)) return fail('這門課程的學費已確認收到，不需要再回報。', 409);
  const { fields, error } = paymentReportFieldsOf(body);
  if (error) return fail(error);
  await pool.query(`UPDATE hr_tc_enrollments SET payment_reported_at=NOW(),
    payment_reported_amount=$2, payment_reported_method=$3, payment_reported_note=$4 WHERE id=$1`,
  [row.id, fields.amount, fields.method, fields.note]);
  await notifyTcPaymentReported({
    centerId: row.center_id, workerName: row.worker_name, className: row.class_name,
    amount: formatMoney(fields.amount, row.currency || 'PHP'),
  }).catch(error => console.error('hr_tc_payment_report_notice_failed', error?.message || 'Error'));
  return NextResponse.json({ ok: true, reported: true });
}

// 「我想報名／候補」：寫意願並通知中心；已報名該班或已有待處理意願就擋下。
async function requestEnrollment(ctx, body) {
  const kind = body.kind === 'waitlist' ? 'waitlist' : 'enroll';
  const cls = (await query(`SELECT cl.id, cl.center_id, cl.name AS class_name, cl.capacity,
      (SELECT COUNT(*)::int FROM hr_tc_enrollments e WHERE e.class_id=cl.id) AS enrolled_count,
      EXISTS(SELECT 1 FROM hr_tc_enrollments e WHERE e.class_id=cl.id AND e.worker_id=$2) AS already_enrolled,
      (SELECT name FROM hr_workers WHERE id=$2) AS worker_name
    FROM hr_tc_classes cl JOIN hr_tc_courses co ON co.id=cl.course_id AND co.active
    WHERE cl.id=$1 AND cl.training_end_date >= CURRENT_DATE - 30`,
  [validId(body.classId) ? body.classId : 0, ctx.workerId]))[0];
  if (!cls) return fail('找不到這個班別，或班別已結束。', 404);
  if (cls.already_enrolled) return fail('你已經報名這個班別了。', 409);
  const full = Boolean(cls.capacity) && cls.enrolled_count >= cls.capacity;
  const effectiveKind = full ? 'waitlist' : kind;
  const inserted = (await pool.query(`INSERT INTO hr_tc_enrollment_requests(worker_id, center_id, class_id, kind, note)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT (worker_id, class_id) WHERE status='pending' DO NOTHING
    RETURNING id`, [ctx.workerId, cls.center_id, cls.id, effectiveKind, clean(body.note)])).rows[0];
  if (!inserted) return fail('你已經送出這個班別的意願，等待訓練中心確認中。', 409);
  await notifyTcEnrollmentRequest({
    centerId: cls.center_id, workerName: cls.worker_name, className: cls.class_name,
    waitlist: effectiveKind === 'waitlist',
  }).catch(error => console.error('hr_tc_request_notice_failed', error?.message || 'Error'));
  return NextResponse.json({ ok: true, requestId: inserted.id, kind: effectiveKind, full });
}

async function cancelRequest(ctx, body) {
  const updated = await pool.query(`UPDATE hr_tc_enrollment_requests
    SET status='cancelled', updated_at=NOW() WHERE id=$1 AND worker_id=$2 AND status='pending'`,
  [validId(body.requestId) ? body.requestId : 0, ctx.workerId]);
  if (!updated.rowCount) return fail('找不到待處理的意願，或已經處理過了。', 404);
  return NextResponse.json({ ok: true, cancelled: true });
}

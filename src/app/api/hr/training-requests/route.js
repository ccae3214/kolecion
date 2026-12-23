import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { paymentReportFieldsOf, isPaid } from '@/lib/hr-tc-payment';
import { notifyTcPaymentReported } from '@/lib/hr-member-notices';
import { formatMoney } from '@/lib/hr-money';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 學員自助閉環（第二輪第 9 項）：「我已繳費」回報。
// 只有工作者本人可用、只動自己的資料；回報不開通課程，
// 要訓練中心在工作區核准才生效（核准走 /api/hr/training-center）。
// 報名由訓練中心或仲介安排，學員端沒有自助報名／候補意願入口。

const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const fail = (message, status = 400) => NextResponse.json({ error: message }, { status });

async function workerContext() {
  const session = await auth();
  if (!session?.user) return { error: fail('Authentication required', 401) };
  const principal = await getHrPrincipal(session);
  if (principal?.role === 'worker' && principal.worker_id) return { workerId: principal.worker_id, principal };
  return { error: fail('僅工作者本人可使用。', 403) };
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


import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { canActOnOrder, ORDER_ASSIST_FORBIDDEN } from '@/lib/hr-order-assist';
import { pickableWorkerJobTypes } from '@/lib/hr-job-type-match';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET ?orderId= → 可代雇主挑選的工作者（工作類型相符、啟用中、沒有進行中案件、菲律賓仲介已相互認證、尚未加入此需求單）。
export async function GET(request) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    const orderId = Number(new URL(request.url).searchParams.get('orderId'));
    if (!Number.isInteger(orderId) || orderId < 1) return NextResponse.json({ error: '需求單資料不正確。' }, { status: 400 });
    const order = (await pool.query(`SELECT o.id,o.job_type,o.employer_id,e.agency_id
      FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1`, [orderId])).rows[0];
    if (!order || !canActOnOrder(principal, { employerId: order.employer_id, employerAgencyId: order.agency_id })) {
      return NextResponse.json({ error: ORDER_ASSIST_FORBIDDEN }, { status: 403 });
    }
    const workers = (await pool.query(`SELECT w.id,w.name,w.nationality,a.name AS agency_name
      FROM hr_workers w JOIN hr_agencies a ON a.id=w.agency_id AND a.active=TRUE AND a.agency_type='philippines'
      WHERE w.status='active' AND w.job_preference=ANY($2::text[])
        AND EXISTS(SELECT 1 FROM hr_agency_certifications ac WHERE ac.taiwan_agency_id=$3 AND ac.philippines_agency_id=w.agency_id
          AND ac.status='certified' AND ac.taiwan_confirmed_at IS NOT NULL AND ac.philippines_confirmed_at IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM hr_cases c WHERE c.worker_id=w.id AND c.status<>'closed')
        AND NOT EXISTS(SELECT 1 FROM hr_job_order_candidates jc JOIN hr_job_order_routes r ON r.id=jc.route_id
          JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1 AND jc.worker_id=w.id
          AND NOT (jc.status='rejected' AND (jc.notes LIKE '%[employer-withdrawal]%' OR jc.notes LIKE '%[agency-withdrawal]%')))
      ORDER BY w.name`, [orderId, pickableWorkerJobTypes(order.job_type), order.agency_id])).rows;
    return NextResponse.json({ workers });
  } catch (error) {
    console.error('hr_order_assist_read_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '無法讀取可挑選的工作者。' }, { status: 503 });
  }
}

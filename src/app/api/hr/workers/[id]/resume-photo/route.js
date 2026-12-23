import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { jobTypeMatchSql } from '@/lib/hr-job-type-match';
import pool, { query } from '@/lib/db';
import { ensureWorkerPhotoSchema, readWorkerPhotoDataUrl } from '@/lib/hr-worker-photo';
import { certifiedPhilippinesAgencyIds } from '@/lib/hr-agency-certification-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const { id: rawId } = await params;
    if (!/^\d+$/.test(String(rawId)) || Number(rawId) < 1) return NextResponse.json({ error: 'Worker ID is invalid.' }, { status: 400 });
    const principal = await getHrPrincipal(session);
    if (!principal?.role) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
    // 雇主挑工作者的清單是依「台灣仲介與菲律賓仲介已互相認證」列出工作者（見 /api/hr 的 availableWorkers），
    // 相片權限也要用同一套條件，否則沒有對應需求單路線的工作者會挑得到、卻看不到相片。
    let certifiedAgencyIds = [];
    if (principal.role === 'employer' && Number(principal.employer_id) > 0) {
      const [employer] = await query('SELECT agency_id FROM hr_employers WHERE id=$1', [Number(principal.employer_id)]);
      certifiedAgencyIds = [...await certifiedPhilippinesAgencyIds(pool, Number(employer?.agency_id) || 0)];
    }
    const rows = await query(`SELECT w.resume_profile->>'photoDataUrl' AS photo_data_url
      FROM hr_workers w
      WHERE w.id=$1 AND (
        $2::text='admin'
        OR ($2::text='worker' AND w.id=$3)
        OR ($2::text='agency' AND (
          w.agency_id=$4 OR EXISTS(
            SELECT 1 FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id
            WHERE c.worker_id=w.id AND e.agency_id=$4
          ) OR EXISTS(
            SELECT 1 FROM hr_job_order_candidates jc
            JOIN hr_job_order_routes r ON r.id=jc.route_id
            JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
            WHERE jc.worker_id=w.id AND jc.case_id IS NOT NULL AND oa.taiwan_agency_id=$4
          )
        ))
        OR ($2::text='employer' AND (
          EXISTS(SELECT 1 FROM hr_cases own_case WHERE own_case.worker_id=w.id AND own_case.employer_id=$5)
          OR EXISTS(SELECT 1 FROM hr_job_order_candidates jc
            JOIN hr_job_order_routes r ON r.id=jc.route_id
            JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
            JOIN hr_job_orders o ON o.id=oa.job_order_id
            WHERE jc.worker_id=w.id AND o.employer_id=$5)
          OR (w.agency_id=ANY($6::bigint[]) AND w.status='active'
            AND EXISTS(SELECT 1 FROM hr_agencies pa WHERE pa.id=w.agency_id AND pa.active AND pa.agency_type='philippines')
            AND NOT EXISTS(SELECT 1 FROM hr_cases open_case WHERE open_case.worker_id=w.id AND open_case.status<>'closed'))
          OR EXISTS(SELECT 1 FROM hr_job_orders o
            JOIN hr_job_order_agencies oa ON oa.job_order_id=o.id
            JOIN hr_employers employer ON employer.id=o.employer_id AND employer.agency_id=oa.taiwan_agency_id
            JOIN hr_job_order_routes r ON r.order_agency_id=oa.id
            JOIN hr_workers available ON available.id=w.id AND available.agency_id=r.philippines_agency_id
            WHERE o.employer_id=$5 AND o.status='open' AND available.status='active'
              AND ${jobTypeMatchSql('available.job_preference','o.job_type')}
              AND NOT EXISTS(SELECT 1 FROM hr_cases any_case WHERE any_case.worker_id=available.id AND any_case.status<>'closed'))
        ))
      )`, [Number(rawId), principal.role, Number(principal.worker_id)||null, Number(principal.agency_id)||null, Number(principal.employer_id)||null, certifiedAgencyIds]);
    if (!rows.length) return NextResponse.json({ error: 'Worker record not found.' }, { status: 404 });
    // 權限已在上面的查詢確認；照片先讀加密表，尚未搬移的舊資料才用 JSONB 裡的值。
    await ensureWorkerPhotoSchema(pool);
    const photoDataUrl = await readWorkerPhotoDataUrl(pool, Number(rawId), rows[0].photo_data_url || '');
    return NextResponse.json({ photoDataUrl }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('hr_worker_resume_photo_failed', error?.name || 'Error');
    return NextResponse.json({ error: 'Could not load resume photo.' }, { status: 500 });
  }
}

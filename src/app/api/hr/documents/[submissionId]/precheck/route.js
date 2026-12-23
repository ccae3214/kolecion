// 單一文件版本的 OCR 預檢結果（上傳後畫面輪詢用）。
// 看得到的人與內容和列表相同：管理者、工作者所屬的菲律賓仲介 → 完整提示；工作者本人 → 只看自己能處理的。
import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureHrIdentitySchema, getHrPrincipal } from '@/lib/hr-access';
import { loadDocumentChecks, precheckAudience } from '@/lib/hr-document-precheck-store';
import { precheckForAudience } from '@/lib/hr-document-precheck';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const { submissionId: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: '文件編號不正確。' }, { status: 400 });
  try {
    await ensureHrIdentitySchema();
    const principal = await getHrPrincipal(session);
    const { rows } = await pool.query(`SELECT r.worker_id, w.agency_id FROM hr_document_submissions s
      JOIN hr_worker_documents r ON r.id=s.requirement_id JOIN hr_workers w ON w.id=r.worker_id WHERE s.id=$1`, [id]);
    if (!rows.length) return NextResponse.json({ error: '找不到文件。' }, { status: 404 });
    const owner = rows[0];
    const audience = precheckAudience(principal, owner.agency_id);
    const isOwnWorker = principal?.role === 'worker' && Number(principal.worker_id) === Number(owner.worker_id);
    if (!audience || (audience === 'worker' && !isOwnWorker)) return NextResponse.json({ error: '此帳號無權查看這份文件的預檢結果。' }, { status: 403 });
    const check = (await loadDocumentChecks(pool, [id])).get(id) || null;
    return NextResponse.json({ precheck: precheckForAudience(check, audience) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('hr_document_precheck_read_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '無法讀取預檢結果。' }, { status: 500 });
  }
}

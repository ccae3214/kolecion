import { createDecipheriv, createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { caseTaiwanAgencySql } from '@/lib/hr-case-agency';
import { ensureHrIdentitySchema, getHrPrincipal } from '@/lib/hr-access';
import { ensureSchema } from '@/lib/hr-schema';
import { canDownloadWorkerDocuments, documentAccessExpired, DOCUMENT_ACCESS_EXPIRED_MESSAGE } from '@/lib/hr-document-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const { submissionId: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: '文件編號不正確。' }, { status: 400 });
  const key = Buffer.from(process.env.HR_DOCUMENT_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) return NextResponse.json({ error: '文件加密金鑰尚未設定。' }, { status: 503 });
  try {
    await ensureSchema();
    await ensureHrIdentitySchema();
    const principal = await getHrPrincipal(session);
    if (!principal) return NextResponse.json({ error: 'HR membership is not configured for this account' }, { status: 403 });
    // 文件屬於工作者：本人、所屬菲律賓仲介、管理者隨時可下載；雇主與案件負責台灣仲介
    // 只限進行中案件（結案後 90 天寬限期），見 hr-document-access.js。
    const result = await pool.query(`SELECT f.*,s.requirement_id,r.worker_id,w.agency_id AS worker_agency_id
      FROM hr_document_files f
      JOIN hr_document_submissions s ON s.id=f.submission_id JOIN hr_worker_documents r ON r.id=s.requirement_id
      JOIN hr_workers w ON w.id=r.worker_id
      WHERE f.submission_id=$1`, [id]);
    if (!result.rowCount) return NextResponse.json({ error: '找不到文件。' }, { status: 404 });
    const file = result.rows[0];
    const worker = { id: file.worker_id, agency_id: file.worker_agency_id };
    const cases = (await pool.query(`SELECT c.employer_id,e.agency_id AS employer_agency_id,${caseTaiwanAgencySql()} AS case_taiwan_agency_id,c.status,c.closed_at,c.updated_at
      FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.worker_id=$1`, [file.worker_id])).rows;
    if (!canDownloadWorkerDocuments(principal, worker, cases)) {
      const expired = documentAccessExpired(principal, worker, cases);
      return NextResponse.json({ error: expired ? DOCUMENT_ACCESS_EXPIRED_MESSAGE : '此帳號無權下載這份文件。' }, { status: 403 });
    }
    const decipher = createDecipheriv('aes-256-gcm', key, file.iv);
    decipher.setAuthTag(file.auth_tag);
    const data = Buffer.concat([decipher.update(file.encrypted_data),decipher.final()]);
    const actualHash = createHash('sha256').update(data).digest();
    const storedHash = Buffer.from(file.sha256, 'hex');
    if (actualHash.length !== storedHash.length || !timingSafeEqual(actualHash, storedHash)) {
      throw new Error('document_integrity_check_failed');
    }
        await pool.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) SELECT id,$2,$3,$4 FROM hr_cases WHERE worker_id=$1', [file.worker_id, session.user?.email || session.user?.lineUserId || '登入會員','下載文件',`文件版本 ${id}`]);
    const preview = new URL(request.url).searchParams.get('preview') === '1';
    const previewableType = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/i.test(file.content_type || '');
    const inline = preview && previewableType;
    return new Response(data, { headers: {
      'Content-Type': inline ? file.content_type : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="document"; filename*=UTF-8''${encodeURIComponent(file.original_filename)}`,
      'Content-Length': String(data.length),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      ...(inline ? { 'Content-Security-Policy': "frame-ancestors 'self'" } : { 'X-Frame-Options': 'DENY' }),
    } });
  } catch (error) {
    console.error('hr_document_download_failed', error?.name || 'Error');
    return NextResponse.json({ error: '無法解密或讀取文件，請確認文件加密金鑰正確。' }, { status: 500 });
  }
}

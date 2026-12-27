import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { recordWorkerLog } from '@/lib/hr-worker-log';
import { describeDocumentUpload } from '@/lib/hr-worker-log-core';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { documentPrecheckEnabled, enqueueDocumentCheck, kickDocumentChecks } from '@/lib/hr-document-precheck-store';
import { queueEventNotice } from '@/lib/hr-member-notices';
import { MAX_UPLOAD_SIZE, cleanFilename, detectContentType, documentKey, encryptFile } from '@/lib/hr-file-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SIZE = MAX_UPLOAD_SIZE;
const clean = (value, max = 1000) => typeof value === 'string' ? value.trim().slice(0, max) : '';


export async function POST(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const principal = await getHrPrincipal(session);
  if (!principal || !['admin','worker','agency'].includes(principal.role)) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交文件。' }, { status: 403 });

  const key = documentKey();
  if (!key) return NextResponse.json({ error: '文件加密尚未設定，請在伺服器設定 HR_DOCUMENT_ENCRYPTION_KEY（32 bytes Base64）後重啟。' }, { status: 503 });

  let form;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: '上傳資料格式不正確。' }, { status: 400 }); }
  const requirementId = Number(form.get('requirementId'));
  const file = form.get('file');
  const note = clean(form.get('note'));
  if (!Number.isSafeInteger(requirementId) || requirementId <= 0 || !file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json({ error: '請選擇案件文件並重新提交。' }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_SIZE) return NextResponse.json({ error: '文件大小需介於 1 byte 到 10 MB。' }, { status: 400 });

  const plain = Buffer.from(await file.arrayBuffer());
  const contentType = detectContentType(plain);
  if (!contentType) return NextResponse.json({ error: '目前只接受 PDF、JPG 與 PNG 文件。' }, { status: 415 });
  const originalFilename = cleanFilename(file.name, '文件');
  const { iv, authTag, encrypted, sha256 } = encryptFile(plain, key);
  const actor = clean(session.user?.email || session.user?.lineUserId || 'LINE 登入', 254);
  // OCR 預檢：同一個交易裡登記待處理，送出後由背景工作在本機 OCR（見 hr-document-precheck-store.js）
  const precheck = documentPrecheckEnabled();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const target = await client.query(`SELECT r.id,r.name,r.applicable,r.worker_id,w.agency_id,w.name AS worker_name
      FROM hr_worker_documents r JOIN hr_workers w ON w.id=r.worker_id
      WHERE r.id=$1 FOR UPDATE OF r`, [requirementId]);
    if (!target.rowCount) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: '找不到文件要求。' }, { status: 404 });
    }
    const requirement = target.rows[0];
    if (!requirement.applicable) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: '此文件已標示為不適用，無法上傳。' }, { status: 409 });
    }
    const ownsWorker = principal.role === 'worker' && Number(principal.worker_id) === Number(requirement.worker_id);
    const ownsAgencyWorker = principal.role === 'agency' && Number(principal.agency_id) === Number(requirement.agency_id);
    if (principal.role !== 'admin' && !ownsWorker && !ownsAgencyWorker) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: '此帳號無權為這位工作者上傳文件。' }, { status: 403 });
    }
    // 冪等：最新一版就是同一個檔案（sha256 相同）且文件不在「退回補件」狀態時，
    // 重送視為同一版本、回既有版號，不多建一版。被退回後重傳同檔是真的要重新
    // 送審（狀態要回到 submitted），所以 returned 時照常建新版。
    const latest = await client.query(`SELECT s.id,s.version_number,f.sha256,r.status
      FROM hr_document_submissions s JOIN hr_document_files f ON f.submission_id=s.id
      JOIN hr_worker_documents r ON r.id=s.requirement_id
      WHERE s.requirement_id=$1 ORDER BY s.version_number DESC LIMIT 1`, [requirementId]);
    if (latest.rows[0]?.sha256 === sha256 && latest.rows[0].status !== 'returned') {
      await client.query('COMMIT');
      return NextResponse.json({ ok: true, submissionId: latest.rows[0].id, version: latest.rows[0].version_number, duplicate: true, precheck: null }, { status: 200 });
    }
    const inserted = await client.query(`INSERT INTO hr_document_submissions(requirement_id,version_number,filename,note,submitted_by)
      SELECT $1,COALESCE(MAX(version_number),0)+1,$2,$3,$4 FROM hr_document_submissions WHERE requirement_id=$1 RETURNING id,version_number`,
      [requirementId, originalFilename, note, actor]);
    const submission = inserted.rows[0];
    await client.query(`INSERT INTO hr_document_files(submission_id,original_filename,content_type,size_bytes,sha256,iv,auth_tag,encrypted_data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [submission.id,originalFilename,contentType,plain.length,sha256,iv,authTag,encrypted]);
    await client.query("UPDATE hr_worker_documents SET status='submitted',review_reason='',updated_at=NOW() WHERE id=$1", [requirementId]);
    if (precheck) await enqueueDocumentCheck(client, submission.id);
    await client.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) SELECT id,$2,$3,$4 FROM hr_cases WHERE worker_id=$1', [requirement.worker_id,actor,'收到文件',`${requirement.name} · 第 ${submission.version_number} 版`]);
    await client.query('COMMIT');
    if (precheck) kickDocumentChecks();
    if (principal.role === 'agency') {
      await recordAgencyAction({ principal, session, action: 'upload', type: 'worker-document', id: requirement.worker_id, name: requirement.name,
        zh: `為工作者上傳了文件「${requirement.name}」第 ${submission.version_number} 版（${originalFilename}）`, en: `Uploaded document "${requirement.name}" v${submission.version_number} for a worker (${originalFilename})` });
    }
    // 工作者操作紀錄：工作者本人、仲介或管理者替這位工作者上傳文件都會記一筆。
    await recordWorkerLog({ workerId: requirement.worker_id, principal, session, targetType: 'worker-document', targetName: requirement.name,
      entry: describeDocumentUpload({ name: requirement.name, version: submission.version_number, filename: originalFilename }) });
    // 工作者上傳文件通知審核者（第 7 項）：菲仲＋管理者，6 小時冷卻防洗版；上傳者本人不收。
    queueEventNotice('document_uploaded', { phAgencyId: requirement.agency_id, excludeMemberId: principal.id || null,
      ref: `worker:${requirement.worker_id}:upload`,
      detail: { who: requirement.worker_name || '', documentName: requirement.name } });
    return NextResponse.json({ ok: true, submissionId: submission.id, version: submission.version_number, precheck: precheck ? { status: 'pending' } : null }, { status: 201 });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('hr_document_upload_failed', error?.name || 'Error');
    return NextResponse.json({ error: '文件儲存失敗，請稍後再試。' }, { status: 500 });
  } finally { client.release(); }
}

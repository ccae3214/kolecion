import { createDecipheriv, createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureHrIdentitySchema, getHrPrincipal } from '@/lib/hr-access';
import { caseTaiwanAgencySql, caseTaiwanAgencyId } from '@/lib/hr-case-agency';
import { createZipStream } from '@/lib/zip-store';
import { MAX_ZIP_SOURCE_BYTES, documentEntryName, safeFileName } from '@/lib/hr-worker-documents-zip';
import { ENTRY_DOCUMENT_ITEMS, entryDocumentChecklist, entryDocumentsManifest, taiwanSimText } from '@/lib/hr-entry-documents';

// 工人入境文件打包下載：護照、簽證、OEC、照片 2x2、外國人入國工作費用及工資切結書（已核准版）
// ＋台灣 SIM 卡號碼文字檔＋入境文件清單（缺件逐項標示）。缺件不擋下載，清單會寫清楚缺什麼。
// 權限沿用文件下載：系統管理者、所屬菲律賓仲介、雇主與雇主所屬台灣仲介；跨機構擋下。
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (message, status) => NextResponse.json({ error: message }, { status });

function accessError(principal, worker, cases) {
  if (!principal || !principal.role) return { status: 403, message: 'HR membership required' };
  if (principal.role === 'admin') return null;
  if (principal.role !== 'employer' && principal.role !== 'agency') return { status: 403, message: '此帳號無權下載這位工作者的文件。' };
  const related = principal.role === 'employer'
    ? cases.some(item => Number(item.employer_id) === Number(principal.employer_id))
    : Number(principal.agency_id) === Number(worker.agency_id) || cases.some(item => Number(caseTaiwanAgencyId(item)) === Number(principal.agency_id));
  return related ? null : { status: 403, message: '此帳號無權下載這位工作者的文件。' };
}

export async function GET(request, { params }) {
  const session = await auth();
  if (!session?.user) return fail('Authentication required', 401);
  const { id: rawId } = await params;
  const workerId = Number(rawId);
  if (!Number.isSafeInteger(workerId) || workerId <= 0) return fail('工作者編號不正確。', 400);
  const key = Buffer.from(process.env.HR_DOCUMENT_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) return fail('文件加密金鑰尚未設定。', 503);
  try {
    await ensureHrIdentitySchema();
    const principal = await getHrPrincipal(session);
    const worker = (await pool.query('SELECT id,name,agency_id,taiwan_sim_number FROM hr_workers WHERE id=$1', [workerId])).rows[0];
    if (!worker) return fail('找不到工作者資料。', 404);
    const cases = (await pool.query(`SELECT c.id,c.employer_id,e.agency_id AS employer_agency_id,${caseTaiwanAgencySql()} AS case_taiwan_agency_id
      FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.worker_id=$1`, [workerId])).rows;
    const denied = accessError(principal, worker, cases);
    if (denied) return fail(denied.message, denied.status);

    const documents = (await pool.query('SELECT id,name,type_key,status,applicable FROM hr_worker_documents WHERE worker_id=$1', [workerId])).rows;
    const checklist = entryDocumentChecklist(documents, worker.taiwan_sim_number);
    const readyIds = checklist.items.filter(item => item.ready).map(item => item.document.id);
    const files = readyIds.length ? (await pool.query(`SELECT r.id AS requirement_id,s.id AS submission_id,
        f.content_type,f.size_bytes,f.sha256
      FROM hr_worker_documents r
      JOIN LATERAL (SELECT s.id FROM hr_document_submissions s
        JOIN hr_document_reviews v ON v.submission_id=s.id AND v.decision='approved'
        WHERE s.requirement_id=r.id ORDER BY s.version_number DESC LIMIT 1) s ON TRUE
      JOIN hr_document_files f ON f.submission_id=s.id
      WHERE r.id=ANY($1::bigint[])`, [readyIds])).rows : [];
    const fileByRequirement = new Map(files.map(file => [Number(file.requirement_id), file]));
    if (files.reduce((sum, file) => sum + Number(file.size_bytes || 0), 0) > MAX_ZIP_SOURCE_BYTES) {
      return fail('入境文件的總大小超過打包上限，請改為逐份下載。', 413);
    }

    const entries = [];
    const manifest = Buffer.from(`\uFEFF${entryDocumentsManifest(worker.name, checklist)}`, 'utf8');
    entries.push({ name: '00_入境文件清單_Entry-documents.txt', size: manifest.length, load: async () => manifest });
    checklist.items.forEach((item, index) => {
      const file = item.ready ? fileByRequirement.get(Number(item.document.id)) : null;
      if (!file) return;
      entries.push({ name: documentEntryName(index, `${safeFileName(worker.name, 'worker')}_${item.label}`, file.content_type), size: Number(file.size_bytes), load: async () => {
        const blob = (await pool.query('SELECT iv,auth_tag,encrypted_data FROM hr_document_files WHERE submission_id=$1', [file.submission_id])).rows[0];
        if (!blob) throw new Error('document_missing');
        const decipher = createDecipheriv('aes-256-gcm', key, blob.iv);
        decipher.setAuthTag(blob.auth_tag);
        const data = Buffer.concat([decipher.update(blob.encrypted_data), decipher.final()]);
        const actual = createHash('sha256').update(data).digest();
        const stored = Buffer.from(file.sha256, 'hex');
        if (actual.length !== stored.length || !timingSafeEqual(actual, stored)) throw new Error('document_integrity_check_failed');
        return data;
      } });
    });
    if (checklist.sim) {
      const simText = Buffer.from(`\uFEFF${taiwanSimText(worker.name, checklist.sim)}`, 'utf8');
      entries.push({ name: `06_${safeFileName(worker.name, 'worker')}_台灣SIM卡號碼.txt`, size: simText.length, load: async () => simText });
    }

    // 第一份文件先解密驗證，金鑰錯誤時回 500 而不是下載到一半中斷。
    if (entries.length > 1 && checklist.items.some(item => item.ready)) {
      const firstFile = await entries[1].load();
      entries[1] = { ...entries[1], load: async () => firstFile };
    }

    const actor = session.user?.email || session.user?.lineUserId || '登入帳號';
    const { stream, length } = createZipStream(entries, {
      onComplete: () => pool.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) SELECT id,$2,$3,$4 FROM hr_cases WHERE worker_id=$1',
        [workerId, actor, '下載工人入境文件', checklist.missing.length ? `缺件：${checklist.missing.join('、')}` : '齊全']),
      onError: error => console.error('hr_entry_documents_zip_stream_failed', error?.message === 'document_integrity_check_failed' ? 'integrity' : error?.name || 'Error'),
    });

    const fileName = `${safeFileName(worker.name, 'worker')}_entry-documents.zip`;
    return new Response(stream, { headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="entry-documents.zip"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length': String(length),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    } });
  } catch (error) {
    console.error('hr_entry_documents_zip_failed', error?.name || 'Error', error?.message === 'document_integrity_check_failed' ? 'integrity' : '');
    return fail('無法產生文件壓縮檔，請確認文件加密金鑰正確後再試。', 500);
  }
}

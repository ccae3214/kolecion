import { NextResponse } from 'next/server';
import pool, { query } from '@/lib/db';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import {
  WORKER_PROGRESS_STEPS, cleanStepDetail, isValidDateText, pickLatestStep, statusSetFor,
} from '@/lib/hr-worker-progress';
import {
  OWNER_LABELS, STEP_OWNERS, WORKFLOW_DENIED_MESSAGES, canManageStep, canTransition, canUpdateWorkflow, workflowBlockReason, isHiddenStep,
} from '@/lib/hr-case-flow';
import { refreshWorkerCases, workerHasArrived } from '@/lib/hr-case-stage';
import { entryGateClosedSql, visaStepBlockedByTdos } from '@/lib/hr-requirements';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { applyAutoStep, deriveAutoSteps } from '@/lib/hr-worker-progress-auto';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { ensureWorkerProgressSchema } from '@/lib/hr-schema';
import { attachDocumentChecks } from '@/lib/hr-document-precheck-store';
import { syncApprovalDateFromWorker } from '@/lib/hr-approval-date-sync';
import { centerScopeSql } from '@/lib/hr-tc-eligibility';
import { trainingCenterIdOf } from '@/lib/hr-training-center-scope';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { syncManualCertificationRecord } from '@/lib/hr-certification-record';

// 菲律賓仲介（與系統管理者）管理「底下工作者」的文件審核與進度安排；訓練中心只能更新「訓練」狀態。
// 文件的審核、適用性切換、上傳與預覽沿用既有 API（/api/hr、/api/hr/documents）；
// 這裡負責：讀取單一工作者的文件＋進度，以及儲存工作者層級的進度（不需要案件）。
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clean = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
const DOCUMENT_ORDER = { submitted: 0, returned: 1, missing: 2, approved: 3 };

// 自動帶入用的來源資料：資料表還沒建立（42P01）或查詢失敗時不影響整頁，只是不帶入。
async function optionalRows(sql, params) {
  try { return await query(sql, params); }
  catch (error) {
    if (error?.code !== '42P01') console.error('hr_worker_progress_auto_source_failed', error?.code || error?.name || 'Error');
    return [];
  }
}

// 回傳 { worker } 或 { response }（錯誤回應）。
async function authorize(principal, workerId, { trainingCenterOk = false } = {}) {
  if (!principal || !principal.role) return { response: NextResponse.json({ error: 'HR membership required' }, { status: 403 }) };
  const isPhilippinesAgency = principal.role === 'agency' && principal.agency_type === 'philippines';
  const isTrainingCenter = principal.role === 'training_center' && trainingCenterOk;
  if (principal.role !== 'admin' && !isPhilippinesAgency && !isTrainingCenter) {
    return { response: NextResponse.json({ error: '僅菲律賓仲介與系統管理者可以管理工作者的文件與進度。' }, { status: 403 }) };
  }
  const rows = await query(`SELECT w.id,w.name,w.nationality,w.job_preference,w.status,w.agency_id,w.taiwan_sim_number,
    w.resume_profile->>'referenceNo' AS reference_no,a.name AS agency_name
    FROM hr_workers w LEFT JOIN hr_agencies a ON a.id=w.agency_id WHERE w.id=$1`, [workerId]);
  if (!rows.length) return { response: NextResponse.json({ error: '找不到工作者資料。' }, { status: 404 }) };
  const worker = rows[0];
  if (principal.role !== 'admin' && !isTrainingCenter && Number(worker.agency_id) !== Number(principal.agency_id)) {
    return { response: NextResponse.json({ error: '只能管理所屬仲介的工作者。' }, { status: 403 }) };
  }
  // 第 13 項中心範圍：訓練中心只能更新本中心範圍內工作者的訓練安排；
  // 正在其他中心班別受訓者不可見也不可改（與訓練安排名單同一套範圍）。
  if (isTrainingCenter) {
    const centerId = trainingCenterIdOf(principal);
    let inScope = false;
    try {
      inScope = !!(await query(`SELECT 1 FROM hr_workers w WHERE w.id=$1 AND ${centerScopeSql('$2', 'w.id')}`, [workerId, centerId])).length;
    } catch { inScope = false; }
    if (!inScope) return { response: NextResponse.json({ error: '這位工作者正在其他訓練中心的班別受訓，不可更新他的訓練安排。' }, { status: 403 }) };
  }
  return { worker, isAdmin: principal.role === 'admin' };
}

export async function GET(request, { params }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const { id: rawId } = await params;
  if (!validId(rawId)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
  const workerId = Number(rawId);
  try {
    await ensureWorkerProgressSchema();
    const principal = await getHrPrincipal(session);
    const access = await authorize(principal, workerId);
    if (access.response) return access.response;

    const [documents, submissions, workerSteps, caseSteps, health, cases, gate, docsOpen, arrived, caseDates, enrolledClasses] = await Promise.all([
      query('SELECT d.* FROM hr_worker_documents d WHERE d.worker_id=$1 ORDER BY d.id', [workerId]),
      query(`SELECT s.id,s.requirement_id,s.version_number,s.filename,s.note,s.submitted_by,s.created_at,
          v.decision,v.reason AS review_reason,v.reviewer,v.created_at AS reviewed_at,
          f.original_filename,f.size_bytes,f.content_type
        FROM hr_document_submissions s JOIN hr_worker_documents d ON d.id=s.requirement_id
        LEFT JOIN hr_document_reviews v ON v.submission_id=s.id LEFT JOIN hr_document_files f ON f.submission_id=s.id
        WHERE d.worker_id=$1 ORDER BY s.requirement_id,s.version_number DESC`, [workerId]),
      query(`SELECT step_key,to_char(started_on,'YYYY-MM-DD') AS started_on,to_char(completed_on,'YYYY-MM-DD') AS completed_on,
          note,detail,updated_by,updated_at FROM hr_worker_progress_steps WHERE worker_id=$1`, [workerId]),
      query(`SELECT DISTINCT ON (s.step_key) s.step_key,to_char(s.started_on,'YYYY-MM-DD') AS started_on,
          to_char(s.completed_on,'YYYY-MM-DD') AS completed_on,s.note,s.detail,s.updated_by,s.updated_at
        FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id
        WHERE c.worker_id=$1 AND (s.started_on IS NOT NULL OR s.completed_on IS NOT NULL OR s.note<>'')
        ORDER BY s.step_key,s.updated_at DESC`, [workerId]),
      query('SELECT medical_status,training_status FROM hr_worker_health_training WHERE worker_id=$1', [workerId]),
      query(`SELECT c.id,c.case_number,c.stage,c.status,c.medical_status,c.training_status,e.name AS employer_name
        FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.worker_id=$1 ORDER BY c.updated_at DESC`, [workerId]),
      query(`SELECT ${entryGateClosedSql('$1')} AS gate_closed`, [workerId]),
      query(`SELECT EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=$1 AND d.required AND d.applicable AND d.status<>'approved') AS documents_open`, [workerId]),
      workerHasArrived(query, workerId),
      optionalRows('SELECT created_at FROM hr_cases WHERE worker_id=$1', [workerId]),
      optionalRows(`SELECT to_char(c.training_start_date,'YYYY-MM-DD') AS start, to_char(c.training_end_date,'YYYY-MM-DD') AS "end"
        FROM hr_tc_enrollments e JOIN hr_tc_classes c ON c.id=e.class_id WHERE e.worker_id=$1`, [workerId]),
    ]);
    // 核准函發文日（單一來源）：需求單發文日優先，其次雇主文件核准日期。
    const approvalRows = await optionalRows(`SELECT to_char(COALESCE(
        (SELECT o.issue_date FROM hr_job_order_candidates cand
           JOIN hr_job_order_routes r ON r.id=cand.route_id
           JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
           JOIN hr_job_orders o ON o.id=oa.job_order_id
           JOIN hr_cases c ON c.id=cand.case_id
          WHERE c.worker_id=$1 AND c.status<>'closed' AND o.issue_date IS NOT NULL
          ORDER BY o.updated_at DESC LIMIT 1),
        (SELECT d.approval_date FROM hr_employer_documents d
           JOIN hr_cases c ON c.employer_id=d.employer_id
          WHERE c.worker_id=$1 AND c.status<>'closed' AND d.doc_type='approval_letter' AND d.approval_date IS NOT NULL
          ORDER BY d.created_at DESC LIMIT 1)
      ),'YYYY-MM-DD') AS approval_date`, [workerId]);

    // OCR 預檢提示（審核用）：訓練中心看不到
    const { submissions: checkedSubmissions } = await attachDocumentChecks(pool, { principal, submissions, workerAgencyOf: () => access.worker.agency_id });
    const submissionsByDocument = new Map();
    for (const item of checkedSubmissions) {
      const row = access.isAdmin ? item : { ...item, submitted_by: undefined, reviewer: undefined };
      const list = submissionsByDocument.get(Number(item.requirement_id)) || [];
      list.push(row);
      submissionsByDocument.set(Number(item.requirement_id), list);
    }
    const documentRows = documents.map(item => {
      const history = submissionsByDocument.get(Number(item.id)) || [];
      return { ...item, submissions: history, latest_submission_id: history[0]?.id || null };
    }).sort((a, b) => (a.applicable === b.applicable ? 0 : a.applicable ? -1 : 1)
      || (DOCUMENT_ORDER[a.status] ?? 9) - (DOCUMENT_ORDER[b.status] ?? 9)
      || Number(Boolean(b.entry_gate)) - Number(Boolean(a.entry_gate)) || Number(a.id) - Number(b.id));

    // 文件核准時間：每份文件最近一次「核准」的審核時間。
    const approvedAt = new Map();
    for (const item of submissions) {
      if (item.decision !== 'approved' || !item.reviewed_at) continue;
      const key = Number(item.requirement_id);
      if (!approvedAt.has(key) || new Date(item.reviewed_at) > new Date(approvedAt.get(key))) approvedAt.set(key, item.reviewed_at);
    }
    const workerStepMap = new Map(workerSteps.map(item => [item.step_key, item]));
    const caseStepMap = new Map(caseSteps.map(item => [item.step_key, item]));
    const medicalStep = pickLatestStep(workerStepMap.get('medical'), caseStepMap.get('medical'));
    const autoSteps = deriveAutoSteps({
      documents: documents.map(item => ({ name: item.name, required: item.required, applicable: item.applicable, status: item.status, approved_at: approvedAt.get(Number(item.id)) || null })),
      caseCreatedAt: caseDates.map(item => item.created_at),
      classes: enrolledClasses,
      medicalOn: medicalStep?.completed_on || '',
      approvalDate: approvalRows[0]?.approval_date || '',
    });
    const steps = WORKER_PROGRESS_STEPS.filter(([stepKey]) => !isHiddenStep(stepKey)).map(([stepKey, label]) => {
      const picked = pickLatestStep(workerStepMap.get(stepKey), caseStepMap.get(stepKey));
      return applyAutoStep({
        step_key: stepKey, label,
        started_on: picked?.started_on || '', completed_on: picked?.completed_on || '', note: picked?.note || '', detail: picked?.detail || '',
        updated_at: picked?.updated_at || null, source: picked?.source || null,
        updated_by: access.isAdmin ? (picked?.updated_by || '') : undefined,
      }, autoSteps[stepKey]);
    });

    return NextResponse.json({
      worker: access.worker, documents: documentRows, steps, cases,
      viewer: {
        is_admin: access.isAdmin,
        can_update_training: canUpdateWorkflow(principal.role, principal.agency_type, 'training'),
        can_update_medical: canUpdateWorkflow(principal.role, principal.agency_type, 'medical'),
        manageable_steps: WORKER_PROGRESS_STEPS.map(([key]) => key).filter(key => !isHiddenStep(key) && canManageStep(principal.role, principal.agency_type, key)),
      },
      health: {
        medical_status: health[0]?.medical_status || 'not_scheduled',
        training_status: health[0]?.training_status || 'not_scheduled',
        gate_closed: Boolean(gate[0]?.gate_closed),
        documents_open: Boolean(docsOpen[0]?.documents_open),
        arrived,
        training_block_reason: workflowBlockReason('training', { gateClosed: Boolean(gate[0]?.gate_closed), documentsOpen: Boolean(docsOpen[0]?.documents_open), arrived }),
        medical_block_reason: workflowBlockReason('medical', { gateClosed: false, documentsOpen: false, arrived }),
      },
    });
  } catch (error) {
    console.error('hr_worker_progress_read_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '無法讀取工作者的文件與進度，請稍後再試。' }, { status: 500 });
  }
}

// 仲介成員的變更寫入該仲介的操作紀錄（系統管理員、訓練中心不在此記錄）。
async function auditWorkerChange(principal, session, workerId, zh, en) {
  if (principal?.role !== 'agency') return;
  let name = '';
  try { name = (await query('SELECT name FROM hr_workers WHERE id=$1', [workerId]))[0]?.name || ''; } catch { /* 紀錄用，查不到名字也不影響操作 */ }
  await recordAgencyAction({ principal, session, action: 'update', type: 'worker-progress', id: workerId, name, zh: `${zh}：${name}`, en: `${en}: ${name}` });
}

export async function PATCH(request, { params }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  const { id: rawId } = await params;
  if (!validId(rawId)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
  const workerId = Number(rawId);
  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: '表單資料格式不正確。' }, { status: 400 }); }
  const actor = clean(session.user?.email || session.user?.lineUserId || 'LINE 登入', 254);
  try {
    await ensureWorkerProgressSchema();
    const principal = await getHrPrincipal(session);
    const trainingOnly = body.type === 'status' && clean(body.workflowType, 20) === 'training';
    const access = await authorize(principal, workerId, { trainingCenterOk: trainingOnly });
    if (access.response) return access.response;

    if (body.type === 'taiwan-sim') {
      const simNumber = clean(body.taiwanSimNumber, 30);
      if (simNumber && !/^[+0-9][0-9\s-]*$/.test(simNumber)) return NextResponse.json({ error: '台灣 SIM 卡號碼格式不正確。' }, { status: 400 });
      await query('UPDATE hr_workers SET taiwan_sim_number=$2,updated_at=NOW() WHERE id=$1', [workerId, simNumber]);
      await auditWorkerChange(principal, session, workerId, '更新了台灣 SIM 卡號碼', 'Updated the Taiwan SIM number');
      return NextResponse.json({ ok: true });
    }
    if (body.type === 'step' || body.type === 'steps') {
      // 單步與多步一次儲存（第三輪第 9 項）共用同一套驗證與權限，整批在同一 transaction。
      const entries = body.type === 'steps'
        ? (Array.isArray(body.steps) ? body.steps : [])
        : [{ stepKey: body.stepKey, startedOn: body.startedOn, completedOn: body.completedOn, note: body.note, detail: body.detail }];
      if (!entries.length || entries.length > 40) return NextResponse.json({ error: '申請程序日期或項目不正確。' }, { status: 400 });
      const prepared = [];
      const seenKeys = new Set();
      for (const entry of entries) {
        const stepKey = clean(entry?.stepKey, 60);
        const step = WORKER_PROGRESS_STEPS.find(([key]) => key === stepKey);
        const startedOn = clean(entry?.startedOn, 10), completedOn = clean(entry?.completedOn, 10);
        if (!step || seenKeys.has(stepKey) || !isValidDateText(startedOn) || !isValidDateText(completedOn)) return NextResponse.json({ error: '申請程序日期或項目不正確。' }, { status: 400 });
        seenKeys.add(stepKey);
        // OEC、簽證由菲律賓仲介辦理；實際入境、入國通報、加保、居留證由台灣仲介辦理。
        if (!canManageStep(principal.role, principal.agency_type, stepKey)) return NextResponse.json({ error: `「${step[1]}」由${OWNER_LABELS[STEP_OWNERS[stepKey]] || '指定單位'}辦理。` }, { status: 403 });
        if (startedOn && completedOn && completedOn < startedOn) return NextResponse.json({ error: '完成日不能早於開始日。' }, { status: 400 });
        // 辦簽證之前要先有 TDOS 文件（核准後才能填簽證日期）。
        const tdosMessage = await visaStepBlockedByTdos(pool, workerId, stepKey, startedOn, completedOn);
        if (tdosMessage) return NextResponse.json({ error: tdosMessage, code: 'tdos_required' }, { status: 409 });
        // 簽證類型、OWWA 雇主、機票資訊：只有這幾個項目有額外欄位，其他項目一律存空字串。
        const detail = cleanStepDetail(stepKey, entry.detail);
        if (!detail.ok) return NextResponse.json({ error: '欄位內容不正確。' }, { status: 400 });
        prepared.push({ stepKey, step, startedOn, completedOn, note: clean(entry.note, 1000), detail });
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE', [workerId]);
        for (const item of prepared) {
          await client.query(`INSERT INTO hr_worker_progress_steps(worker_id,step_key,started_on,completed_on,note,updated_by,detail,updated_at)
            VALUES($1,$2,$3::date,$4::date,$5,$6,$7,NOW())
            ON CONFLICT(worker_id,step_key) DO UPDATE SET started_on=EXCLUDED.started_on,completed_on=EXCLUDED.completed_on,
              note=EXCLUDED.note,detail=EXCLUDED.detail,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
          [workerId, item.stepKey, item.startedOn || null, item.completedOn || null, item.note, actor, item.detail.value]);
          // 同步到這位工作者尚未結案的案件，讓案件頁（台灣仲介、雇主、工作者）看到同一份進度。
          await client.query(`INSERT INTO hr_application_steps(case_id,step_key,label,started_on,completed_on,note,detail,updated_by,updated_at)
            SELECT c.id,$2,$3,$4::date,$5::date,$6,$8,$7,NOW() FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed'
            ON CONFLICT(case_id,step_key) DO UPDATE SET started_on=EXCLUDED.started_on,completed_on=EXCLUDED.completed_on,
              note=EXCLUDED.note,detail=EXCLUDED.detail,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
          [workerId, item.stepKey, item.step[1], item.startedOn || null, item.completedOn || null, item.note, actor, item.detail.value]);
          await client.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
            SELECT c.id,$2,'更新申請程序',$3 FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed'`,
          [workerId, actor, `${item.step[1]} · ${item.completedOn || item.startedOn || '更新備註'}`]);
        }
        // 核准函日期單一來源：步驟發函日同步回需求單發文日與雇主文件核准日期。
        const contractIssue = prepared.find(item => item.stepKey === 'contract_issue' && item.completedOn);
        if (contractIssue) {
          await syncApprovalDateFromWorker(async (sql, params) => (await client.query(sql, params)).rows, { workerId, date: contractIssue.completedOn, actor });
        }
        await refreshWorkerCases(async (sql, params) => (await client.query(sql, params)).rows, workerId);
        await client.query('COMMIT');
        const labels = prepared.map(item => item.step[1]).join('、');
        await auditWorkerChange(principal, session, workerId, `更新了申請程序「${labels}」`, `Updated application steps "${labels}"`);
        return NextResponse.json({ ok: true, updated: prepared.length });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    }

    if (body.type === 'status') {
      const kind = clean(body.workflowType, 20), status = clean(body.status, 30);
      // 訓練由訓練中心（與管理者）安排；抵台體檢由台灣仲介（與管理者）安排，菲律賓仲介只能查看。
      if (!canUpdateWorkflow(principal.role, principal.agency_type, kind)) {
        return NextResponse.json({ error: WORKFLOW_DENIED_MESSAGES[kind] || '訓練或抵台體檢項目不正確。' }, { status: kind === 'training' || kind === 'medical' ? 403 : 400 });
      }
      const statuses = statusSetFor(kind);
      if (!statuses.has(status)) return NextResponse.json({ error: '訓練或抵台體檢狀態不正確。' }, { status: 400 });
      const column = kind === 'medical' ? 'medical_status' : 'training_status';
      const client = await pool.connect();
      const runInTransaction = async (sql, params) => (await client.query(sql, params)).rows;
      try {
        await client.query('BEGIN');
        await client.query('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE', [workerId]);
        await client.query('INSERT INTO hr_worker_health_training(worker_id) VALUES($1) ON CONFLICT(worker_id) DO NOTHING', [workerId]);
        const current = await client.query(`SELECT ${column} AS current_status FROM hr_worker_health_training WHERE worker_id=$1 FOR UPDATE`, [workerId]);
        const flags = await client.query(`SELECT
          ${entryGateClosedSql('$1')} AS gate_closed,
          EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=$1 AND d.required AND d.applicable AND d.status<>'approved') AS documents_open`, [workerId]);
        const arrived = await workerHasArrived(runInTransaction, workerId);
        const currentStatus = current.rows[0]?.current_status || 'not_scheduled';
        const blocked = workflowBlockReason(kind, { gateClosed: flags.rows[0]?.gate_closed, documentsOpen: flags.rows[0]?.documents_open, arrived });
        if (blocked && status !== 'not_scheduled') {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: blocked }, { status: 409 });
        }
        if (!canTransition(kind, currentStatus, status)) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '此狀態不能直接跳轉，請依流程逐步更新。' }, { status: 409 });
        }
        await client.query(`UPDATE hr_worker_health_training SET ${column}=$2,updated_by=$3,updated_at=NOW() WHERE worker_id=$1`, [workerId, status, actor]);
        // 手動標記訓練取證／退回同步進個人取證紀錄（第 14 項，與案件頁入口同一套）。
        if (kind === 'training' && (status === 'certified' || currentStatus === 'certified')) {
          await ensureTrainingCenterSchema();
          await syncManualCertificationRecord(runInTransaction, workerId,
            { certificationName: '', status: status === 'certified' ? 'obtained' : 'revoked', source: 'manual' });
        }
        // 這位工作者尚未結案的案件同步更新，案件階段才會跟著前進。
        await client.query(`UPDATE hr_cases SET ${column}=$2,updated_at=NOW() WHERE worker_id=$1 AND status<>'closed'`, [workerId, status]);
        await client.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
          SELECT c.id,$2,$3,$4 FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed'`,
        [workerId, actor, kind === 'medical' ? '更新抵台體檢安排' : '更新訓練安排', status]);
        await refreshWorkerCases(runInTransaction, workerId);
        await client.query('COMMIT');
        await auditWorkerChange(principal, session, workerId, `${kind === 'medical' ? '更新了抵台體檢安排' : '更新了訓練安排'}（${status}）`, `${kind === 'medical' ? 'Updated arrival medical exam arrangement' : 'Updated training arrangement'} (${status})`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: '更新項目不正確。' }, { status: 400 });
  } catch (error) {
    console.error('hr_worker_progress_update_failed', error?.code || error?.name || 'Error');
    return NextResponse.json({ error: '儲存失敗，請稍後再試。' }, { status: 500 });
  }
}

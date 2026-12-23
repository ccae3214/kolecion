// 案件相關：建立案件、補文件要求、新增待辦。
// 每個 handler 自己宣告 allow（哪些角色能用）；沒有任何 handler 符合時由 index.js 回 403／400。
import pool, { query } from '@/lib/db';
import { NextResponse } from 'next/server';
import { newCaseNumber } from '@/lib/hr-case-number';
import { insertWorkerDocuments, insertCaseCertifications } from '@/lib/hr-requirements';
import { assertCaseAgenciesCertified } from '@/lib/hr-agency-certification-store';
import { inheritTrainingOnCaseCreate } from '@/lib/hr-case-inherit-training';
import { TASK_CATEGORIES, APPLICATION_STEPS, clean, WORKER_JOB_PREFERENCES, validId, validDate, recordActivity, recordWorkerActivity, refreshCaseStage, refreshWorkerCases } from '../_shared';
import { ensureDefaultCaseFeesForCase } from '@/lib/hr-case-fees-store';
import { queueEventNotice } from '@/lib/hr-member-notices';
import { canPickMore, ORDER_CAPACITY_ERRORS } from '@/lib/hr-order-capacity';
import { withTransaction } from '@/lib/hr-transaction';

export const createCase = {
  types: ["case"],
  allow: principal => principal.role === 'admin',
  async run({ principal, session, body, actor }) {
    if (!validId(body.employerId) || !validId(body.workerId)) return NextResponse.json({ error: '請選擇雇主與工作者。' }, { status: 400 });
    if (principal.role === 'admin') {
      const workerMember = await query(`SELECT w.id FROM hr_workers w
        JOIN hr_members m ON m.worker_id=w.id
        WHERE w.id=$1 AND w.status='active' AND m.role='worker' AND m.active=TRUE
        LIMIT 1`, [Number(body.workerId)]);
      if (!workerMember.length) return NextResponse.json({ error: '工作者必須是啟用中的工作者類型會員。' }, { status: 400 });
    }
    if (body.assignedMemberId && !validId(body.assignedMemberId)) return NextResponse.json({ error: '所屬業務格式不正確。' }, { status: 400 });
    if (!validDate(body.expectedStartDate)) return NextResponse.json({ error: '預計日期格式不正確。' }, { status: 400 });
    const jobType=clean(body.jobType,120);
    if (jobType && !WORKER_JOB_PREFERENCES.has(jobType)) return NextResponse.json({ error: '請選擇有效的職類。' }, { status: 400 });
    const assignedMemberId=body.assignedMemberId?Number(body.assignedMemberId):null;
    const certificationError=await assertCaseAgenciesCertified(pool,Number(body.employerId),Number(body.workerId));
    if(certificationError)return NextResponse.json({error:certificationError},{status:409});
    if(assignedMemberId){
      const validAssignee=await query(`SELECT m.id FROM hr_members m JOIN hr_employers e ON e.agency_id=m.agency_id
        WHERE m.id=$1 AND m.role='agency' AND m.active=TRUE AND e.id=$2 AND ($3::text='admin' OR m.agency_id=$4)`,[assignedMemberId,Number(body.employerId),principal.role,principal.agency_id||null]);
      if(!validAssignee.length)return NextResponse.json({error:'請選擇該雇主所屬台灣仲介的有效會員。'},{status:400});
    }
    // 手動建案與錄用路徑收斂（第 11 項）：同一交易內查重複案件、建預設費用、
    // 消耗需求單名額、通知四方，不再繞過全鏈副作用。
    const employerId = Number(body.employerId), workerId = Number(body.workerId);
    const client = await pool.connect();
    let result, noticeInfo = null;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE', [workerId]);
      const existing = await client.query("SELECT id FROM hr_cases WHERE worker_id=$1 AND status<>'closed' LIMIT 1", [workerId]);
      if (existing.rowCount) { await client.query('ROLLBACK'); return NextResponse.json({ error: '此工作者已有進行中的正式申辦案件，不能重複建案。' }, { status: 409 }); }
      const parties = (await client.query(`SELECT e.name AS employer_name,e.agency_id AS tw_agency_id,e.status AS employer_status,
          w.name AS worker_name,w.agency_id AS ph_agency_id,w.status AS worker_status,w.resume_profile
        FROM hr_employers e, hr_workers w WHERE e.id=$1 AND w.id=$2`, [employerId, workerId])).rows[0];
      if (!parties) { await client.query('ROLLBACK'); return NextResponse.json({ error: '找不到雇主或工作者資料。' }, { status: 404 }); }
      if (parties.employer_status !== 'active' || parties.worker_status !== 'active') {
        await client.query('ROLLBACK'); return NextResponse.json({ error: '雇主或工作者已停用，無法建立案件。' }, { status: 409 });
      }
      // 消耗名額：指定 jobOrderId，或雇主唯一一張同職類 open 需求單；額滿就擋下。
      let order = null;
      if (validId(body.jobOrderId)) {
        order = (await client.query('SELECT id,status,headcount FROM hr_job_orders WHERE id=$1 AND employer_id=$2 FOR UPDATE', [Number(body.jobOrderId), employerId])).rows[0] || null;
        if (!order) { await client.query('ROLLBACK'); return NextResponse.json({ error: '找不到此雇主的需求單。' }, { status: 404 }); }
      } else if (jobType) {
        const open = await client.query("SELECT id,status,headcount FROM hr_job_orders WHERE employer_id=$1 AND job_type=$2 AND status='open' ORDER BY id FOR UPDATE", [employerId, jobType]);
        if (open.rowCount === 1) order = open.rows[0];
      }
      if (order && (!parties.tw_agency_id || !parties.ph_agency_id)) {
        await client.query('ROLLBACK');
        return NextResponse.json({ error: '雇主或工作者尚未綁定仲介，無法把案件掛到需求單消耗名額；請先補齊所屬仲介。' }, { status: 409 });
      }
      if (order) {
        const hiredCount = (await client.query(`SELECT count(*)::int AS n FROM hr_job_order_candidates c
          JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
          WHERE oa.job_order_id=$1 AND c.status='passed'`, [order.id])).rows[0].n;
        if (!canPickMore({ status: order.status, headcount: order.headcount, hiredCount })) {
          await client.query('ROLLBACK'); return NextResponse.json({ error: ORDER_CAPACITY_ERRORS.noSlots }, { status: 409 });
        }
      }
      const caseNumber = newCaseNumber();
      result = (await client.query(`INSERT INTO hr_cases(case_number,employer_id,worker_id,assigned_member_id,job_type,expected_start_date,notes)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [caseNumber, employerId, workerId, assignedMemberId, jobType, body.expectedStartDate || null, clean(body.notes, 4000)])).rows;
      await insertWorkerDocuments(client, workerId, parties.resume_profile);
      await insertCaseCertifications(client, result[0].id, jobType);
      await client.query(`INSERT INTO hr_application_steps(case_id,step_key,label)
        VALUES ${APPLICATION_STEPS.map((_, index) => `($1,$${index * 2 + 2},$${index * 2 + 3})`).join(',')}
        ON CONFLICT(case_id,step_key) DO NOTHING`, [result[0].id, ...APPLICATION_STEPS.flat()]);
      await ensureDefaultCaseFeesForCase(client, result[0].id, actor);
      await inheritTrainingOnCaseCreate(client, { caseId: result[0].id, workerId });
      if (order) {
        // 把這位工作者掛到需求單人選並標記已錄用，名額與案件對得起來；額滿自動 filled。
        await client.query(`INSERT INTO hr_job_order_agencies(job_order_id,taiwan_agency_id,broker_member_id)
          VALUES($1,$2,$3) ON CONFLICT(job_order_id,taiwan_agency_id) DO NOTHING`, [order.id, parties.tw_agency_id, assignedMemberId]);
        const dispatch = (await client.query('SELECT id FROM hr_job_order_agencies WHERE job_order_id=$1 AND taiwan_agency_id=$2', [order.id, parties.tw_agency_id])).rows[0];
        const route = (await client.query(`INSERT INTO hr_job_order_routes(order_agency_id,philippines_agency_id,notes)
          VALUES($1,$2,'管理者手動建案') ON CONFLICT(order_agency_id,philippines_agency_id) DO UPDATE SET notes=hr_job_order_routes.notes RETURNING id`,
          [dispatch.id, parties.ph_agency_id])).rows[0];
        await client.query(`INSERT INTO hr_job_order_candidates(route_id,worker_id,status,case_id,notes,proposed_by)
          VALUES($1,$2,'passed',$3,'管理者手動建案錄用',$4)
          ON CONFLICT(route_id,worker_id) DO UPDATE SET status='passed',case_id=EXCLUDED.case_id,updated_at=NOW()`,
          [route.id, workerId, result[0].id, principal.id || null]);
        await client.query(`UPDATE hr_job_orders SET status=CASE WHEN (SELECT count(*) FROM hr_job_order_candidates c
            JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
            WHERE oa.job_order_id=$1 AND c.status='passed') >= headcount THEN 'filled' ELSE status END,updated_at=NOW() WHERE id=$1`, [order.id]);
      }
      await client.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) VALUES($1,$2,$3,$4)',
        [result[0].id, actor, '建立案件', caseNumber]);
      noticeInfo = { ...parties, caseNumber, orderId: order?.id || null };
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
    await refreshCaseStage(result[0].id);
    queueEventNotice('case_created', { workerId, employerId, twAgencyId: noticeInfo.tw_agency_id, phAgencyId: noticeInfo.ph_agency_id,
      excludeMemberId: principal.id || null, ref: `case:${result[0].id}:created`,
      detail: { who: noticeInfo.worker_name, employer: noticeInfo.employer_name, caseNumber: noticeInfo.caseNumber } });
    return NextResponse.json({ ...result[0], job_order_id: noticeInfo.orderId }, { status: 201 });
  },
};

export const addRequirement = {
  types: ["requirement"],
  allow: principal => principal.role === 'admin',
  async run({ principal, session, body, actor }) {
    // 額外的文件要求加在工作者身上（可傳 workerId，或傳 caseId 由案件找到工作者）。
    let workerId = validId(body.workerId) ? Number(body.workerId) : null;
    if (!workerId && validId(body.caseId)) workerId = Number((await query('SELECT worker_id FROM hr_cases WHERE id=$1', [Number(body.caseId)]))[0]?.worker_id) || null;
    if (!workerId) return NextResponse.json({ error: '請選擇工作者。' }, { status: 400 });
    const name = clean(body.name, 160);
    if (!name) return NextResponse.json({ error: '請填寫文件名稱。' }, { status: 400 });
    // 新增文件要求＋activity＋階段重算同一交易（盲點 15）。
    const result = await withTransaction(pool, async (client, run) => {
      const rows = await run(`INSERT INTO hr_worker_documents(worker_id,name,required,entry_gate,applicability_source)
        VALUES($1,$2,$3,$4,'manual') ON CONFLICT(worker_id,name) DO NOTHING RETURNING *`, [workerId, name, body.required !== false, body.entryGate === true]);
      if (!rows.length) return rows;
      await recordWorkerActivity(client, workerId, actor, '新增文件要求', name);
      await refreshWorkerCases(workerId, client);
      return rows;
    });
    if (!result.length) return NextResponse.json({ error: '這位工作者已經有同名的文件。' }, { status: 409 });
    const workerInfo = (await query('SELECT name,agency_id FROM hr_workers WHERE id=$1', [workerId]))[0];
    queueEventNotice('requirement_added', { workerId, phAgencyId: workerInfo?.agency_id,
      excludeMemberId: principal.id || null, ref: `requirement:${result[0].id}:added`,
      detail: { who: workerInfo?.name || '', documentName: name } });
    return NextResponse.json(result[0], { status: 201 });
  },
};

export const addTask = {
  types: ["task"],
  allow: principal => principal.role === 'admin',
  async run({ principal, session, body, actor }) {
    if (!validId(body.caseId)) return NextResponse.json({ error: '請選擇案件。' }, { status: 400 });
    const title = clean(body.title,200), category = clean(body.category,30) || 'other';
    if (!title || !TASK_CATEGORIES.has(category) || !validDate(body.dueDate)) return NextResponse.json({ error: '待辦內容或日期不正確。' }, { status: 400 });
    const result = await withTransaction(pool, async (client, run) => {
      const rows = await run(`INSERT INTO hr_case_tasks(case_id,title,category,due_date,notes)
        VALUES($1,$2,$3,$4,$5) RETURNING *`, [Number(body.caseId),title,category,body.dueDate || null,clean(body.notes,2000)]);
      await recordActivity(Number(body.caseId), actor, '新增待辦', title, client);
      return rows;
    });
    return NextResponse.json(result[0], { status: 201 });
  },
};

// 工作需求單：雇主建單、管理者指派仲介、菲律賓仲介指定人選、雇主直接挑選。
// 每個 handler 自己宣告 allow（哪些角色能用）；沒有任何 handler 符合時由 index.js 回 403／400。
import pool, { query } from '@/lib/db';
import { NextResponse } from 'next/server';
import { isWithdrawnRecommendation } from '@/lib/hr-candidate-withdrawal';
import { isAgencyPairCertified, assertPhilippinesAgenciesCertified } from '@/lib/hr-agency-certification-store';
import { cleanCareRecipient, jobOrderExtrasError, needsCareRecipient, parseIssueDate, parseMonthlySalary, parseWorkPeriod } from '@/lib/hr-employer-profile';
import { clean, validId, validDate } from '../_shared';
import { parseOrderFields } from '../_order-fields';
import { isEmployerWithdrawn } from '@/lib/hr-order-retract';
import { canActOnOrder, pickActorPrefix, ORDER_ASSIST_FORBIDDEN } from '@/lib/hr-order-assist';
import { jobTypeMatchSql, pickableWorkerJobTypes } from '@/lib/hr-job-type-match';
import { syncApprovalDateFromOrder } from '@/lib/hr-approval-date-sync';
import { recommendCandidate as recommendCandidateStore } from '@/lib/hr-recommend-candidate-store';
import { queueEventNotice } from '@/lib/hr-member-notices';
import { queueAgencySystemPush } from '@/lib/hr-chat-system-push';
import { canPickMore, ORDER_CAPACITY_ERRORS } from '@/lib/hr-order-capacity';
import { validateBatchIds, summarizeBatchResults, batchResultRow } from '@/lib/hr-batch-match';

// 雇主本人，或雇主所屬台灣仲介代雇主建立（body.employerId 指定雇主，下方驗證 agency_id 相符）。
export const createJobOrder = {
  types: ["job-order"],
  allow: principal => principal.role === 'employer' || (principal.role === 'agency' && principal.agency_type === 'taiwan'),
  async run({ principal, session, body, actor }) {
    const onBehalf = principal.role === 'agency';
    const employerId = onBehalf ? Number(body.employerId) : Number(principal.employer_id);
    const agencyAssignments = Array.isArray(body.taiwanAgencyAssignments)
      ? body.taiwanAgencyAssignments.map(item => ({ agencyId:Number(item.agencyId), brokerMemberId:item.brokerMemberId ? Number(item.brokerMemberId) : null }))
      : (Array.isArray(body.taiwanAgencyIds) ? body.taiwanAgencyIds.map(id=>({agencyId:Number(id),brokerMemberId:null})) : []);
    const agencyIds = [...new Set(agencyAssignments.map(item=>item.agencyId))];
    const headcount = Number(body.headcount), jobType = clean(body.jobType,120);
    if (!validId(employerId) || agencyAssignments.length!==1 || !agencyIds.length || !agencyIds.every(validId) || !Number.isInteger(headcount) || headcount < 1 || headcount > 100 || !jobType || !validDate(body.expectedStartDate)) return NextResponse.json({error:'工作需求單只能指定一家所屬台灣仲介，並請填寫工作類型與需求人數。'},{status:400});
    const orderSalary=parseMonthlySalary(body.monthlySalary);
    const orderWorkPeriod=parseWorkPeriod(body.workMonths,body.workDays),orderIssueDate=parseIssueDate(body.issueDate);
    const orderCare=needsCareRecipient(jobType)?cleanCareRecipient(body.careRecipient):{};
    const orderExtrasError=jobOrderExtrasError({jobType,monthlySalary:body.monthlySalary,workMonths:body.workMonths,workDays:body.workDays,issueDate:body.issueDate,careRecipient:orderCare});
    if(orderExtrasError)return NextResponse.json({error:orderExtrasError},{status:400});
    if (agencyAssignments.some(item=>item.brokerMemberId!==null&&!validId(item.brokerMemberId))) return NextResponse.json({error:'業務資料格式不正確。'},{status:400});
    const employerRecord=await query('SELECT id,agency_id,status FROM hr_employers WHERE id=$1',[employerId]);
    if(!employerRecord.length)return NextResponse.json({error:'找不到雇主資料，請聯絡管理者確認會員指派。'},{status:404});
    if(employerRecord[0].status!=='active')return NextResponse.json({error:'雇主資料目前已停用，請聯絡管理者啟用後再建立工作需求單。'},{status:409});
    if(!employerRecord[0].agency_id)return NextResponse.json({error:'雇主資料尚未指派所屬台灣仲介，請聯絡管理者設定。'},{status:400});
    if(onBehalf&&Number(employerRecord[0].agency_id)!==Number(principal.agency_id))return NextResponse.json({error:'只能幫自己機構所屬的雇主建立需求單。'},{status:403});
    if(Number(employerRecord[0].agency_id)!==agencyIds[0])return NextResponse.json({error:'工作需求單只能送交雇主目前所屬的台灣仲介。'},{status:403});
    const validAgencies = await query("SELECT id FROM hr_agencies WHERE id=ANY($1::bigint[]) AND agency_type='taiwan' AND active=TRUE",[agencyIds]);
    if (validAgencies.length !== agencyIds.length) return NextResponse.json({error:'所選台灣仲介資料無效。'},{status:400});
    const brokerIds=agencyAssignments.map(item=>item.brokerMemberId).filter(Boolean);
    if(brokerIds.length){
      const brokers=await query("SELECT id,agency_id FROM hr_members WHERE id=ANY($1::bigint[]) AND role='agency' AND active=TRUE",[brokerIds]);
      if(brokers.length!==new Set(brokerIds).size||agencyAssignments.some(item=>item.brokerMemberId&&!brokers.some(broker=>Number(broker.id)===item.brokerMemberId&&Number(broker.agency_id)===item.agencyId))) return NextResponse.json({error:'所選業務必須是該台灣仲介機構底下的有效會員。'},{status:400});
    }
    const client=await pool.connect();
    try { await client.query('BEGIN');
      const employer=await client.query('SELECT id,agency_id,status FROM hr_employers WHERE id=$1 FOR UPDATE',[employerId]);
      if(!employer.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到雇主資料。'},{status:404});}
      if(employer.rows[0].status!=='active'){await client.query('ROLLBACK');return NextResponse.json({error:'雇主資料目前已停用，請聯絡管理者啟用後再建立工作需求單。'},{status:409});}
      if(Number(employer.rows[0].agency_id)!==agencyIds[0]||(onBehalf&&Number(employer.rows[0].agency_id)!==Number(principal.agency_id))){await client.query('ROLLBACK');return NextResponse.json({error:'雇主所屬仲介已變更，請重新整理後再建立需求單。'},{status:409});}
      const order=await client.query(`INSERT INTO hr_job_orders(employer_id,job_type,headcount,description,expected_start_date,monthly_salary,care_recipient,work_months,work_days,issue_date) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) RETURNING *`,[employerId,jobType,headcount,clean(body.description,3000),body.expectedStartDate||null,orderSalary.value,JSON.stringify(orderCare),orderWorkPeriod.months,orderWorkPeriod.days,orderIssueDate.value]);
      for(const assignment of agencyAssignments) await client.query('INSERT INTO hr_job_order_agencies(job_order_id,taiwan_agency_id,broker_member_id) VALUES($1,$2,$3)',[order.rows[0].id,assignment.agencyId,assignment.brokerMemberId]);
      // 核准函日期單一來源：建單填的發文日同步到雇主文件（還沒有案件時先同步這處）。
      await syncApprovalDateFromOrder(async(sql,params)=>(await client.query(sql,params)).rows,{orderId:order.rows[0].id,date:orderIssueDate.value,actor});
      const employerName=(await client.query('SELECT name FROM hr_employers WHERE id=$1',[employerId])).rows[0]?.name||'';
      await client.query('COMMIT');
      // 雇主建單通知台仲（第 7 項）：有指定業務只通知業務。
      queueEventNotice('order_created',{twAgencyId:agencyIds[0],brokerMemberId:agencyAssignments[0]?.brokerMemberId||null,brokerOnly:!!agencyAssignments[0]?.brokerMemberId,
        excludeMemberId:principal.id||null,ref:`order:${order.rows[0].id}:created`,
        detail:{orderId:order.rows[0].id,employer:employerName,jobType,headcount}});
      return NextResponse.json(order.rows[0],{status:201});
    } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
  },
};

// 管理者替雇主新增需求單：送交雇主目前所屬的台灣仲介，可選填指定業務。
export const adminCreateJobOrder = {
  types: ["job-order-admin-create"],
  allow: principal => principal.role === 'admin',
  async run({ body }) {
    const employerId = Number(body.employerId), brokerMemberId = body.brokerMemberId ? Number(body.brokerMemberId) : null;
    if (!validId(employerId) || (brokerMemberId !== null && !validId(brokerMemberId))) return NextResponse.json({ error: '請選擇雇主。' }, { status: 400 });
    const parsed = parseOrderFields(body);
    if (parsed.error) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const v = parsed.values;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const employer = await client.query('SELECT id,name,agency_id,status FROM hr_employers WHERE id=$1 FOR UPDATE', [employerId]);
      if (!employer.rowCount) { await client.query('ROLLBACK'); return NextResponse.json({ error: '找不到雇主資料。' }, { status: 404 }); }
      if (employer.rows[0].status !== 'active') { await client.query('ROLLBACK'); return NextResponse.json({ error: '雇主資料目前已停用，請先啟用後再建立需求單。' }, { status: 409 }); }
      if (!employer.rows[0].agency_id) { await client.query('ROLLBACK'); return NextResponse.json({ error: '雇主資料尚未指派所屬台灣仲介，請先設定。' }, { status: 400 }); }
      if (brokerMemberId) {
        const broker = await client.query("SELECT id FROM hr_members WHERE id=$1 AND role='agency' AND agency_id=$2 AND active=TRUE", [brokerMemberId, employer.rows[0].agency_id]);
        if (!broker.rowCount) { await client.query('ROLLBACK'); return NextResponse.json({ error: '指定業務必須是雇主所屬仲介的有效會員。' }, { status: 400 }); }
      }
      const order = await client.query('INSERT INTO hr_job_orders(employer_id,job_type,headcount,description,expected_start_date,monthly_salary,care_recipient,work_months,work_days,issue_date) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) RETURNING *', [employerId, v.jobType, v.headcount, v.description, v.expectedStartDate, v.salary, JSON.stringify(v.care), v.work.months, v.work.days, v.issue]);
      await client.query('INSERT INTO hr_job_order_agencies(job_order_id,taiwan_agency_id,broker_member_id) VALUES($1,$2,$3)', [order.rows[0].id, employer.rows[0].agency_id, brokerMemberId]);
      await syncApprovalDateFromOrder(async(sql,params)=>(await client.query(sql,params)).rows,{orderId:order.rows[0].id,date:v.issue});
      await client.query('COMMIT');
      queueEventNotice('order_created',{twAgencyId:employer.rows[0].agency_id,brokerMemberId,brokerOnly:!!brokerMemberId,
        ref:`order:${order.rows[0].id}:created`,detail:{orderId:order.rows[0].id,employer:employer.rows[0].name,jobType:v.jobType,headcount:v.headcount}});
      return NextResponse.json({ ...order.rows[0], name: `${employer.rows[0].name}的${v.jobType}` }, { status: 201 });
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  },
};

export const assignTaiwanAgency = {
  types: ["job-order-admin-assignment"],
  allow: principal => principal.role === 'admin',
  async run({ principal, session, body, actor }) {
    const jobOrderId=Number(body.jobOrderId),agencyId=Number(body.taiwanAgencyId),brokerMemberId=body.brokerMemberId?Number(body.brokerMemberId):null;
    if(!validId(jobOrderId)||!validId(agencyId)||(brokerMemberId!==null&&!validId(brokerMemberId)))return NextResponse.json({error:'媒合需求或仲介資料不正確。'},{status:400});
    const employerAgency=await query(`SELECT e.agency_id FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1`,[jobOrderId]);
    if(!employerAgency.length)return NextResponse.json({error:'找不到媒合需求單。'},{status:404});
    if(!validId(employerAgency[0].agency_id)||Number(employerAgency[0].agency_id)!==agencyId)return NextResponse.json({error:'媒合需求只能指派給雇主所屬台灣仲介及其業務。'},{status:403});
    const agency=await query("SELECT id FROM hr_agencies WHERE id=$1 AND agency_type='taiwan' AND active=TRUE",[agencyId]);
    if(!agency.length)return NextResponse.json({error:'請選擇啟用中的台灣仲介。'},{status:400});
    if(brokerMemberId){const broker=await query("SELECT id FROM hr_members WHERE id=$1 AND role='agency' AND agency_id=$2 AND active=TRUE",[brokerMemberId,agencyId]);if(!broker.length)return NextResponse.json({error:'業務必須是該仲介機構底下的啟用會員。'},{status:400});}
    const assignment=await query(`INSERT INTO hr_job_order_agencies(job_order_id,taiwan_agency_id,broker_member_id) SELECT o.id,$2,$3 FROM hr_job_orders o WHERE o.id=$1 ON CONFLICT(job_order_id,taiwan_agency_id) DO UPDATE SET broker_member_id=EXCLUDED.broker_member_id RETURNING *`,[jobOrderId,agencyId,brokerMemberId]);
    if(!assignment.length)return NextResponse.json({error:'找不到媒合需求單。'},{status:404});
    // 管理員指派通知台仲（第 7 項）。
    const orderInfo=(await query(`SELECT e.name AS employer_name,a.name AS agency_name FROM hr_job_orders o
      JOIN hr_employers e ON e.id=o.employer_id JOIN hr_agencies a ON a.id=$2 WHERE o.id=$1`,[jobOrderId,agencyId]))[0];
    queueEventNotice('agency_assigned',{twAgencyId:agencyId,brokerMemberId,brokerOnly:!!brokerMemberId,
      ref:`order:${jobOrderId}:assigned:${agencyId}:${brokerMemberId||''}`,
      detail:{orderId:jobOrderId,employer:orderInfo?.employer_name||'',agencyName:orderInfo?.agency_name||''}});
    return NextResponse.json(assignment[0],{status:201});
  },
};

export const assignPhilippinesAgencies = {
  types: ["job-order-admin-philippines-assignment"],
  allow: principal => principal.role === 'admin',
  async run({ principal, session, body, actor }) {
    const orderAgencyId=Number(body.orderAgencyId),agencyIds=Array.isArray(body.philippinesAgencyIds)?[...new Set(body.philippinesAgencyIds.map(Number))]:[];
    if(!validId(orderAgencyId)||!Array.isArray(body.philippinesAgencyIds)||agencyIds.some(id=>!validId(id)))return NextResponse.json({error:'需求單或菲律賓仲介資料不正確。'},{status:400});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const dispatch=await client.query(`SELECT oa.id,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,e.name AS employer_name,ta.name AS taiwan_agency_name
        FROM hr_job_order_agencies oa JOIN hr_job_orders o ON o.id=oa.job_order_id
        JOIN hr_employers e ON e.id=o.employer_id JOIN hr_agencies ta ON ta.id=oa.taiwan_agency_id
        WHERE oa.id=$1 FOR UPDATE OF oa,o`,[orderAgencyId]);
      if(!dispatch.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到需求單的台灣仲介指派資料。'},{status:404});}
      const philippines=await client.query("SELECT id,name FROM hr_agencies WHERE id=ANY($1::bigint[]) AND active=TRUE AND agency_type='philippines'",[agencyIds]);
      if(philippines.rowCount!==agencyIds.length){await client.query('ROLLBACK');return NextResponse.json({error:'請選擇有效且啟用中的菲律賓仲介。'},{status:400});}
      const uncertifiedAgencies=await assertPhilippinesAgenciesCertified(client,orderAgencyId,dispatch.rows[0].taiwan_agency_id,agencyIds);
      if(uncertifiedAgencies.length){await client.query('ROLLBACK');return NextResponse.json({error:`下列菲律賓仲介尚未與台灣仲介 ${dispatch.rows[0].taiwan_agency_name} 完成相互認證：${uncertifiedAgencies.join('、')}`},{status:409});}
      const removedRoutes=await client.query(`SELECT r.id FROM hr_job_order_routes r
        WHERE r.order_agency_id=$1 AND NOT (r.philippines_agency_id=ANY($2::bigint[]))
          AND EXISTS(SELECT 1 FROM hr_job_order_candidates c WHERE c.route_id=r.id)`,[orderAgencyId,agencyIds]);
      if(removedRoutes.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'已有人選指定或面試紀錄的菲律賓仲介不可移除。'},{status:409});}
      await client.query('DELETE FROM hr_job_order_routes WHERE order_agency_id=$1 AND NOT (philippines_agency_id=ANY($2::bigint[]))',[orderAgencyId,agencyIds]);
      const newRoutes=[];
      for(const agency of philippines.rows){
        const route=await client.query(`INSERT INTO hr_job_order_routes(order_agency_id,philippines_agency_id,notes)
          VALUES($1,$2,'管理者直接指派') ON CONFLICT(order_agency_id,philippines_agency_id) DO NOTHING RETURNING id,order_agency_id,philippines_agency_id`,[orderAgencyId,agency.id]);
        if(route.rowCount)newRoutes.push({...route.rows[0],philippines_agency_name:agency.name});
      }
      const systemRooms=[];
      for(const route of newRoutes){
        const message=`管理者已將媒合需求單 #${dispatch.rows[0].job_order_id}（${dispatch.rows[0].employer_name}）直接指派給台灣仲介 ${dispatch.rows[0].taiwan_agency_name} 與菲律賓仲介 ${route.philippines_agency_name}，請雙方直接聯繫媒合。`;
        for(const agencyId of [Number(dispatch.rows[0].taiwan_agency_id),Number(route.philippines_agency_id)]){
          const room=await client.query(`INSERT INTO hr_chat_rooms(room_type,agency_id) VALUES('agency',$1)
            ON CONFLICT(agency_id) WHERE room_type='agency' DO UPDATE SET agency_id=EXCLUDED.agency_id RETURNING id`,[agencyId]);
          await client.query(`INSERT INTO hr_chat_messages(room_id,member_id,sender_name,sender_role,body)
            VALUES($1,$2,$3,'admin',$4)`,[room.rows[0].id,principal.id||null,principal.name||session.user.name||'管理者',message]);
          systemRooms.push({roomId:room.rows[0].id,agencyId,body:message,route});
        }
      }
      const routes=await client.query(`SELECT r.id,r.order_agency_id,r.philippines_agency_id,a.name AS philippines_agency_name
        FROM hr_job_order_routes r JOIN hr_agencies a ON a.id=r.philippines_agency_id WHERE r.order_agency_id=$1 ORDER BY a.name`,[orderAgencyId]);
      await client.query('COMMIT');
      // 聊天系統訊息走推播＋指派通知（第 7 項）。
      for(const item of systemRooms)queueAgencySystemPush([{roomId:item.roomId,agencyId:item.agencyId}],{senderMemberId:principal.id||null,senderName:principal.name||'管理者',body:item.body});
      for(const route of newRoutes)queueEventNotice('agency_assigned',{twAgencyId:dispatch.rows[0].taiwan_agency_id,phAgencyId:route.philippines_agency_id,
        ref:`order:${dispatch.rows[0].job_order_id}:assigned-ph:${route.philippines_agency_id}`,
        detail:{orderId:dispatch.rows[0].job_order_id,employer:dispatch.rows[0].employer_name,agencyName:route.philippines_agency_name}});
      return NextResponse.json({routes:routes.rows},{status:201});
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  },
};

// 菲律賓仲介指定人選；系統管理員代入菲律賓工作區時以 body.agencyId 指定代辦機構（見 hr-recommend-candidate-store）。
export const recommendCandidate = {
  types: ["job-order-candidate"],
  allow: principal => principal.role === 'admin' || (principal.role === 'agency' && principal.agency_type === 'philippines'),
  async run({ principal, body }) {
    const result = await recommendCandidateStore(query, principal, body, { queueEventNotice });
    return NextResponse.json(result.body, { status: result.status });
  },
};

export const employerPickCandidate = {
  types: ["job-order-employer-candidate"],
  allow: principal => principal.role === 'employer' || principal.role === 'admin' || (principal.role === 'agency' && principal.agency_type === 'taiwan'),
  async run({ principal, session, body, actor }) {
    const orderId=Number(body.orderId),workerId=Number(body.workerId);
    if(!validId(orderId)||!validId(workerId))return NextResponse.json({error:'工作需求或工作者資料不正確。'},{status:400});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const order=await client.query(`SELECT o.id,o.job_type,o.status,o.headcount,o.employer_id,e.agency_id,e.name employer_name
        FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id
        WHERE o.id=$1 FOR UPDATE OF o,e`,[orderId]);
      if(!order.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到需求單或尚未指派台灣仲介。'},{status:404});}
      const orderItem=order.rows[0];
      if(!canActOnOrder(principal,{employerId:orderItem.employer_id,employerAgencyId:orderItem.agency_id})){await client.query('ROLLBACK');return NextResponse.json({error:ORDER_ASSIST_FORBIDDEN},{status:403});}
      if(orderItem.status!=='open'){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已額滿或取消，無法再挑選工作者。'},{status:409});}
      // 挑選 API 看已錄用人數（第 11 項）：狀態被改回 open 也不能超額挑人。
      const hiredCount=(await client.query(`SELECT count(*)::int AS n FROM hr_job_order_candidates c
        JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        WHERE oa.job_order_id=$1 AND c.status='passed'`,[orderId])).rows[0].n;
      if(!canPickMore({status:orderItem.status,headcount:orderItem.headcount,hiredCount})){await client.query('ROLLBACK');return NextResponse.json({error:ORDER_CAPACITY_ERRORS.noSlots},{status:409});}
      const advanced=await client.query(`SELECT 1 FROM hr_job_order_candidates c
        JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
        WHERE oa.job_order_id=$1 AND c.status IN ('scheduled','passed') LIMIT 1`,[orderId]);
      // 需求 2 人以上時，部分人選進入面試或錄用不影響挑選其餘名額；額滿由上面的 status 檢查擋下。
      if(advanced.rowCount&&Number(orderItem.headcount)<=1){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已進入面試或錄用階段，無法再挑選工作者。'},{status:409});}
      const agency=await client.query("SELECT id,name FROM hr_agencies WHERE id=$1 AND active=TRUE AND agency_type='taiwan'",[orderItem.agency_id]);
      if(!agency.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'雇主尚未指派有效的台灣仲介，請聯絡管理者確認。'},{status:409});}
      await client.query(`INSERT INTO hr_job_order_agencies(job_order_id,taiwan_agency_id,broker_member_id)
        VALUES($1,$2,NULL) ON CONFLICT(job_order_id,taiwan_agency_id) DO NOTHING`,[orderId,orderItem.agency_id]);
      const dispatch=await client.query(`SELECT oa.id,ta.name AS taiwan_agency_name
        FROM hr_job_order_agencies oa JOIN hr_agencies ta ON ta.id=oa.taiwan_agency_id
        WHERE oa.job_order_id=$1 AND oa.taiwan_agency_id=$2 FOR UPDATE OF oa`,[orderId,orderItem.agency_id]);
      if(!dispatch.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'無法將需求單指派給雇主目前所屬仲介。'},{status:409});}
      orderItem.order_agency_id=dispatch.rows[0].id;
      orderItem.taiwan_agency_name=dispatch.rows[0].taiwan_agency_name;
      const worker=await client.query(`SELECT w.id,w.name,w.agency_id,a.name philippines_agency_name
        FROM hr_workers w JOIN hr_agencies a ON a.id=w.agency_id AND a.active=TRUE AND a.agency_type='philippines'
        WHERE w.id=$1 AND w.status='active' AND w.job_preference=ANY($2::text[])
          AND NOT EXISTS(SELECT 1 FROM hr_cases c WHERE c.worker_id=w.id AND c.status<>'closed')
        FOR UPDATE OF w`,[workerId,pickableWorkerJobTypes(orderItem.job_type)]);
      if(!worker.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'此工作者不符合工作類型（家庭看護與家庭幫傭可互挑）、已停用或已有進行中案件。'},{status:409});}
      if(!(await isAgencyPairCertified(client,orderItem.agency_id,worker.rows[0].agency_id))){await client.query('ROLLBACK');return NextResponse.json({error:'您的台灣仲介尚未與此工作者所屬的菲律賓仲介完成相互認證，無法挑選。'},{status:403});}
      const selectedRoute=await client.query(`INSERT INTO hr_job_order_routes(order_agency_id,philippines_agency_id,notes)
        VALUES($1,$2,'雇主直接挑選工作者') ON CONFLICT(order_agency_id,philippines_agency_id)
        DO UPDATE SET notes=hr_job_order_routes.notes RETURNING id`,
      [orderItem.order_agency_id,worker.rows[0].agency_id]);
      // 系統管理者用自己的名義指定人選；台灣仲介是代雇主挑選。
      const pickNote=principal.role==='employer'?'由雇主直接挑選':principal.role==='admin'?'由系統管理者指定':'代雇主挑選';
      // 先前被撤回（雇主撤回，或菲律賓仲介撤回指定）的人選可以再挑／再指定：直接回到「待面試」（同一筆人選紀錄），不是新增第二筆。
      const previous=await client.query('SELECT id,status,notes FROM hr_job_order_candidates WHERE route_id=$1 AND worker_id=$2 FOR UPDATE',[selectedRoute.rows[0].id,workerId]);
      const selected=previous.rowCount&&(isEmployerWithdrawn(previous.rows[0])||isWithdrawnRecommendation(previous.rows[0]))
        ?await client.query(`UPDATE hr_job_order_candidates SET status='proposed',interview_at=NULL,proposed_by=$2,notes=$3,updated_at=NOW() WHERE id=$1 RETURNING *`,[previous.rows[0].id,principal.id||null,pickNote])
        :await client.query(`INSERT INTO hr_job_order_candidates(route_id,worker_id,proposed_by,notes)
        VALUES($1,$2,$3,$4) ON CONFLICT(route_id,worker_id) DO NOTHING RETURNING *`,
      [selectedRoute.rows[0].id,workerId,principal.id||null,pickNote]);
      if(!selected.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'這位工作者已加入此需求單。'},{status:409});}

      const message=principal.role==='admin'
        ?`系統管理者已將工作者 ${worker.rows[0].name} 指定到需求單 #${orderId}（雇主 ${orderItem.employer_name}，${orderItem.job_type}）。請台灣仲介與菲律賓仲介聯繫安排後續面試。`
        :`雇主 ${orderItem.employer_name} 已從需求單 #${orderId} 挑選工作者 ${worker.rows[0].name}（${orderItem.job_type}）。請台灣仲介與菲律賓仲介聯繫安排後續面試。`;
      const chatBody=(principal.role==='admin'?'':pickActorPrefix(principal.role))+message;
      const systemRooms=[];
      for(const agencyId of [Number(orderItem.agency_id),Number(worker.rows[0].agency_id)]){
        const room=await client.query(`INSERT INTO hr_chat_rooms(room_type,agency_id) VALUES('agency',$1)
          ON CONFLICT(agency_id) WHERE room_type='agency' DO UPDATE SET agency_id=EXCLUDED.agency_id RETURNING id`,[agencyId]);
        await client.query(`INSERT INTO hr_chat_messages(room_id,member_id,sender_name,sender_role,body)
          VALUES($1,$2,$3,$5,$4)`,[room.rows[0].id,principal.id||null,principal.name||session.user.name||'雇主',chatBody,principal.role]);
        systemRooms.push({roomId:room.rows[0].id,agencyId});
      }
      await client.query('COMMIT');
      // 聊天系統訊息走推播＋挑選通知工作者／菲仲／台仲（第 7 項）。
      queueAgencySystemPush(systemRooms,{senderMemberId:principal.id||null,senderName:principal.name||session.user.name||'雇主',body:chatBody});
      queueEventNotice('candidate_picked',{workerId,twAgencyId:orderItem.agency_id,phAgencyId:worker.rows[0].agency_id,
        excludeMemberId:principal.id||null,ref:`candidate:${selected.rows[0].id}:picked`,
        detail:{orderId,who:worker.rows[0].name,employer:orderItem.employer_name}});
      return NextResponse.json(selected.rows[0],{status:201});
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  },
};

// 批次指定（第四輪第 15 項）：逐筆走既有單筆路徑（同一套權限／名額／認證檢查），
// 一筆失敗不擋其他筆，逐筆回報成功或失敗原因。雇主挑選與菲仲指定各一支。
export const employerPickCandidateBatch = {
  types: ["job-order-employer-candidate-batch"],
  allow: principal => principal.role === 'employer' || principal.role === 'admin' || (principal.role === 'agency' && principal.agency_type === 'taiwan'),
  async run(ctx) {
    const { body } = ctx;
    const checked = validateBatchIds(body.workerIds);
    if (checked.error) return NextResponse.json({ error: checked.error }, { status: 400 });
    const results = [];
    for (const workerId of checked.ids) {
      try {
        const response = await employerPickCandidate.run({ ...ctx, body: { ...body, workerId } });
        results.push(await batchResultRow(workerId, response));
      } catch (error) {
        console.error('hr_batch_pick_item_failed', workerId, error?.code || error?.name || 'Error');
        results.push({ id: workerId, ok: false, status: 500, error: '處理失敗，請稍後再試。' });
      }
    }
    return NextResponse.json(summarizeBatchResults(results));
  },
};

export const recommendCandidateBatch = {
  types: ["job-order-candidate-batch"],
  allow: principal => principal.role === 'admin' || (principal.role === 'agency' && principal.agency_type === 'philippines'),
  async run({ principal, body }) {
    const checked = validateBatchIds(body.workerIds);
    if (checked.error) return NextResponse.json({ error: checked.error }, { status: 400 });
    const results = [];
    for (const workerId of checked.ids) {
      try {
        const result = await recommendCandidateStore(query, principal, { ...body, workerId }, { queueEventNotice });
        results.push(await batchResultRow(workerId, result));
      } catch (error) {
        console.error('hr_batch_recommend_item_failed', workerId, error?.code || error?.name || 'Error');
        results.push({ id: workerId, ok: false, status: 500, error: '處理失敗，請稍後再試。' });
      }
    }
    return NextResponse.json(summarizeBatchResults(results));
  },
};

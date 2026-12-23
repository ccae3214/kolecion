import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAdminAction } from '@/lib/hr-audit';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { CASE_FEE_ERRORS, CASE_FEE_LABELS, formatFeeAmount, isAdminPrincipal } from '@/lib/hr-case-fees';
import { batchUpdateCaseFees, caseAccountReconciliation, createCaseFees, ensureCaseFeeSchema, listCaseFees, listHiredCaseFeesCases, listMyCaseFees, monthlyCaseFeeReport, updateCaseFee, voidCaseFee } from '@/lib/hr-case-fees-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 案件費用：管理員管理全部；付款人（工作者／雇主）唯讀自己應付的（第四輪第 13 項）；仲介一律 403。
//   GET    ?mine=1   → { fees, payments }（付款人：自己應付費用＋我付過的費用彙整）
//   GET    不帶參數  → { cases }（管理員，只列已錄用案件，供「費用與請款」選擇）
//   GET    ?caseId=  → { fees, jobType }（管理員）
//   GET    ?reconcile=caseId → 三帳對帳（管理員：訂金＋案件費用＋訓練繳費）
//   GET    ?report=monthly[&month=YYYY-MM] → { month, months, rows, summary }（每月已錄用的工作者與對應費用，依幣別分開）
//   POST   { caseId, plan:true } 依職類建立預設費用；{ caseId, feeType, amount, note?, dueOn? } 新增單筆
//   PATCH  { id, amount?, status?, paidOn?, note?, dueOn? }  更新
//   PATCH  { type:'batch', caseId, status, paidOn?, ids? }  批次更新收款狀態／收款日
//   PATCH  { type:'void-fee', id, reason }          作廢（保留紀錄，不硬刪除）

const fail = (code, status) => NextResponse.json({ error: CASE_FEE_ERRORS[code] || code, code }, { status });
const actorName = (session, principal) => String(principal.name || session.user?.name || session.user?.email || 'LINE 登入').slice(0, 254);

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensureCaseFeeSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function context({ payerRead = false } = {}) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  const payer = payerRead && ['worker', 'employer'].includes(principal?.role);
  if (!isAdminPrincipal(principal) && !payer) return { error: fail('forbidden', 403) };
  return { session, principal };
}

async function audit(ctx, action, result, phrase) {
  const body = result.body;
  await recordAdminAction({ principal: ctx.principal, session: ctx.session, action, type: 'billing', id: body.id || null, name: body.caseLabel || '', phrase, details: body.auditDetails });
}
const zhLabel = type => CASE_FEE_LABELS.zh[type] || type;

async function readBody(request) { try { return await request.json(); } catch { return null; } }
const respond = result => NextResponse.json(result.body, { status: result.status });

export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams;
    const ctx = await context({ payerRead: params.get('mine') === '1' });
    if (ctx.error) return ctx.error;
    if (params.get('mine') === '1') return respond(await listMyCaseFees(pool, ctx.principal));
    if (params.get('report') === 'monthly') return respond(await monthlyCaseFeeReport(pool, ctx.principal, params.get('month')));
    if (params.get('reconcile')) return respond(await caseAccountReconciliation(pool, ctx.principal, params.get('reconcile')));
    const caseId = params.get('caseId');
    return respond(caseId ? await listCaseFees(pool, ctx.principal, caseId) : await listHiredCaseFeesCases(pool, ctx.principal));
  } catch (error) {
    console.error('hr_case_fees_read_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await readBody(request);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const result = await createCaseFees(pool, ctx.principal, body, actorName(ctx.session, ctx.principal));
    if (result.status < 300) {
      const phrase = body.plan === true ? `依職類建立 ${result.body.created} 筆案件費用` : `新增案件費用「${zhLabel(result.body.feeType)}」${formatFeeAmount(result.body.amount, result.body.feeType)}`;
      await audit(ctx, '新增', result, phrase).catch(() => console.error('hr_case_fees_audit_failed'));
    }
    return respond(result);
  } catch (error) {
    console.error('hr_case_fees_create_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

export async function PATCH(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await readBody(request);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    if (body.type === 'void-fee') {
      const result = await voidCaseFee(pool, ctx.principal, body, actorName(ctx.session, ctx.principal));
      if (result.status < 300) await audit(ctx, '更新', result, `作廢案件費用「${zhLabel(result.body.feeType)}」`).catch(() => console.error('hr_case_fees_audit_failed'));
      return respond(result);
    }
    if (body.type === 'batch') {
      const result = await batchUpdateCaseFees(pool, ctx.principal, body);
      if (result.status < 300) await audit(ctx, '更新', result, `批次更新 ${result.body.updated} 筆案件費用的收款狀態`).catch(() => console.error('hr_case_fees_audit_failed'));
      return respond(result);
    }
    const result = await updateCaseFee(pool, ctx.principal, body);
    if (result.status < 300) await audit(ctx, '更新', result, `更新案件費用「${zhLabel(result.body.feeType)}」`).catch(() => console.error('hr_case_fees_audit_failed'));
    return respond(result);
  } catch (error) {
    console.error('hr_case_fees_update_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

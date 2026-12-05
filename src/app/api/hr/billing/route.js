import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { recordAdminAction } from '@/lib/hr-audit';
import { recordAgencyAction } from '@/lib/hr-agency-audit';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { BILLING_ERRORS, billingActor, formatMoney } from '@/lib/hr-billing';
import { createInvoice, ensureBillingSchema, listBilling, recordPayment, voidInvoice, voidPayment } from '@/lib/hr-billing-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 費用與請款（台灣仲介與系統管理者）。
//   GET    → { invoices（含收款）, cases（可開單的案件）, summary（對帳摘要）, canManage }
//   POST   { type: 'invoice', caseId, payer, feeType, amount, dueDate?, description? }  開立請款單
//   POST   { type: 'payment', invoiceId, amount, paidOn?, method?, note? }               登記收款
//   PATCH  { type: 'void-invoice', invoiceId, reason }                                    作廢請款單
//   PATCH  { type: 'void-payment', paymentId, reason }                                    作廢收款
// 請款單與收款不能刪除（財務紀錄），只能作廢並留下原因。

const fail = (code, status) => NextResponse.json({ error: BILLING_ERRORS[code] || code, code }, { status });
const actorName = (session, principal) => String(principal.name || session.user?.name || session.user?.email || 'LINE 登入').slice(0, 254);

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensureBillingSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function context() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  if (!billingActor(principal)) return { error: fail('forbidden', 403) };
  return { session, principal };
}

// 操作紀錄：管理者寫系統管理員操作紀錄，台灣仲介成員寫仲介操作紀錄。失敗只記 log，不影響操作。
async function audit({ principal, session, action, row, zh, en }) {
  const name = row.invoice_number || '';
  if (principal.role === 'admin') {
    await recordAdminAction({ principal, session, action: action === 'create' ? '新增' : '更新', type: 'billing', id: row.id, name, phrase: zh });
  } else {
    await recordAgencyAction({ principal, session, action, type: 'billing', id: row.id, name, zh, en });
  }
}

export async function GET() {
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const result = await listBilling(pool, ctx.principal);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('hr_billing_read_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

async function readBody(request) {
  try { return await request.json(); } catch { return null; }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await readBody(request);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const { session, principal } = ctx;
    const who = actorName(session, principal);
    if (body.type === 'invoice') {
      const result = await createInvoice(pool, principal, body, who);
      if (result.status === 201) {
        const row = result.body;
        await audit({ principal, session, action: 'create', row, zh: `開立了請款單「${row.invoice_number}」（${row.case_label}，${formatMoney(row.amount)}）`, en: `Issued invoice "${row.invoice_number}" (${row.case_label}, ${formatMoney(row.amount)})` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'payment') {
      const result = await recordPayment(pool, principal, body, who);
      if (result.status === 201) {
        const row = result.body;
        await audit({ principal, session, action: 'update', row: { ...row, id: row.invoice_id }, zh: `登記了請款單「${row.invoice_number}」的收款 ${formatMoney(row.amount)}`, en: `Recorded a payment of ${formatMoney(row.amount)} on invoice "${row.invoice_number}"` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    return fail('bad_action', 400);
  } catch (error) {
    console.error('hr_billing_write_failed', error?.code || error?.name || 'Error');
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
    const { session, principal } = ctx;
    const who = actorName(session, principal);
    if (body.type === 'void-invoice') {
      const result = await voidInvoice(pool, principal, body, who);
      if (result.status === 200) {
        const row = result.body;
        await audit({ principal, session, action: 'update', row, zh: `作廢了請款單「${row.invoice_number}」`, en: `Voided invoice "${row.invoice_number}"` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'void-payment') {
      const result = await voidPayment(pool, principal, body, who);
      if (result.status === 200) {
        const row = result.body;
        await audit({ principal, session, action: 'update', row: { ...row, id: row.invoice_id }, zh: `作廢了請款單「${row.invoice_number}」的一筆收款 ${formatMoney(row.amount)}`, en: `Voided a payment of ${formatMoney(row.amount)} on invoice "${row.invoice_number}"` });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    return fail('bad_action', 400);
  } catch (error) {
    console.error('hr_billing_write_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

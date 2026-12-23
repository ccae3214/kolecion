import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { auth } from '@/auth';
import { ensureSchema } from '@/lib/hr-schema';
import { getHrPrincipal } from '@/lib/hr-access';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { CONSENT_ERRORS, consentViewer } from '@/lib/hr-student-consent';
import { ensureStudentConsentSchema, readConsent, signConsent } from '@/lib/hr-student-consent-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 學員報名及同意書。
//   GET  （工作者）            → { record（已簽署內容或 null）, prefill（尚未簽署時的預填資料）, canSign }
//   GET  （管理者／訓練中心） → 不帶參數：已簽署清單；?workerId=N：該工作者簽署的內容（含簽名圖）。
//        訓練中心（含子帳號）只限本中心報名學員，跨中心 403；管理者不限。
//   POST （僅工作者本人）       → 簽署；同一版只能簽一次，簽署後不能修改
const fail = (code, status) => NextResponse.json({ error: CONSENT_ERRORS[code] || code, code }, { status });

let schemaPromise;
function ensureTables() {
  schemaPromise ||= (async () => { await ensureSchema(); await ensureStudentConsentSchema(pool); })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

async function context() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  await ensureTables();
  const principal = await getHrPrincipal(session);
  if (!consentViewer(principal)) return { error: fail('forbidden', 403) };
  return { principal };
}

export async function GET(request) {
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const workerId = new URL(request.url).searchParams.get('workerId');
    const result = await readConsent(pool, ctx.principal, workerId);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('hr_student_consent_read_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

export async function POST(request) {
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。', code: 'origin' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('bad_body', 400);
  try {
    const ctx = await context();
    if (ctx.error) return ctx.error;
    const result = await signConsent(pool, ctx.principal, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('hr_student_consent_write_failed', error?.code || error?.name || 'Error');
    return fail('server', 500);
  }
}

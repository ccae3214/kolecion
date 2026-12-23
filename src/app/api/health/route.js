import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { checkReadiness } from '@/lib/hr-readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Readiness endpoint（系統盲點 3）：公開、免登入，給 deploy 健康檢查與外部監控打。
// DB SELECT 1 通且最近一次啟動 migration 成功才回 200，否則 503。
// 只回粗粒度狀態，不回 error message / code / 步驟名稱等敏感資訊。
// 注意：這支不能觸發 migration（不呼叫 ensure*），只讀現況。
export async function GET() {
  const result = await checkReadiness({ queryFn: sql => pool.query(sql) });
  const { ready, ...body } = result;
  return NextResponse.json(body, {
    status: ready ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

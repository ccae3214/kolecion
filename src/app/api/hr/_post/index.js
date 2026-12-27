// POST /api/hr 的動作分派：依 body.type 找到對應 handler，並用該 handler 自己的 allow 檢查角色。
// 沒有任何 handler 允許時：非管理者回 403，管理者回 400（動作名稱不正確）。
import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import pool from '@/lib/db';
import { withIdempotency } from '@/lib/hr-idempotency';
import { createJobOrder, adminCreateJobOrder, assignTaiwanAgency, assignPhilippinesAgencies, recommendCandidate, employerPickCandidate, employerPickCandidateBatch, recommendCandidateBatch } from './job-orders';
import { createAgencyWorker, createAgency, createMember, createEmployerOrWorker } from './people';
import { createCase, addRequirement, addTask } from './cases';

export const POST_HANDLERS = [
  createJobOrder,
  adminCreateJobOrder,
  assignTaiwanAgency,
  assignPhilippinesAgencies,
  recommendCandidate,
  employerPickCandidate,
  employerPickCandidateBatch,
  recommendCandidateBatch,
  createAgencyWorker,
  createAgency,
  createMember,
  createEmployerOrWorker,
  createCase,
  addRequirement,
  addTask,
];

// 新增類 POST 冪等：帶 Idempotency-Key 時同 key 重送回第一次回應、不重複建立；
// 沒帶 key 照常執行。指派/指定類已有 ON CONFLICT 語意，不在這裡包。
const CREATE_TYPES = new Set(['worker', 'employer', 'agency', 'member', 'job-order', 'job-order-admin-create', 'case', 'requirement', 'task']);

export async function dispatchPost(ctx) {
  const { principal, body } = ctx;
  const handler = POST_HANDLERS.find(item => item.types.includes(body.type) && item.allow(principal));
  if (handler && CREATE_TYPES.has(body.type)) {
    const result = await withIdempotency(pool, {
      key: ctx.idempotencyKey,
      actor: principal.id ? `member:${principal.id}` : `actor:${createHash('sha256').update(ctx.actor || '').digest('hex').slice(0, 32)}`,
      route: `POST /api/hr:${body.type}`,
      body,
    }, async () => {
      const response = await handler.run(ctx);
      return { status: response.status, body: await response.clone().json().catch(() => ({})) };
    });
    return NextResponse.json(result.body, { status: result.status });
  }
  if (handler) return handler.run(ctx);
  if (principal.role !== 'admin') return NextResponse.json({ error: 'HR admin access required' }, { status: 403 });
  return NextResponse.json({ error: '新增項目不正確。' }, { status: 400 });
}

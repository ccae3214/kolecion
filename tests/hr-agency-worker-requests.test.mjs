import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { canReviewWorkerRequests, normalizeWorkerRequestAction, publicWorkerRequest, WORKER_REQUEST_ERRORS } from '../src/lib/hr-agency-worker-requests.js';
import { approveWorkerRequest, rejectWorkerRequest, listPendingWorkerRequests, countPendingWorkerRequests } from '../src/lib/hr-agency-worker-requests-store.js';
import { PH_REVIEW_EN, translatePhReviewPattern } from '../src/lib/hr-translations-ph-review.js';
import { workspaceTasks } from '../src/lib/hr-workflow.js';
import { TOURS } from '../src/lib/hr-onboarding.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// 假的資料庫：依 SQL 關鍵字回應，並記錄所有語句。
function fakePool({ agencyActive = true, request = { id: 5, display_name: 'ana reyes', email: 'ana@example.com', line_user_id: null, last_worker_id: null } } = {}) {
  const log = [];
  const client = {
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      log.push({ text, params });
      if (/FROM hr_agencies/.test(text)) return agencyActive ? { rowCount: 1, rows: [{ id: 7, name: 'Manila Agency', agency_type: 'philippines' }] } : { rowCount: 0, rows: [] };
      if (/FROM hr_members/.test(text) && /FOR UPDATE/.test(text)) {
        const [id, agencyId] = params;
        return request && Number(id) === request.id && Number(agencyId) === 7 ? { rowCount: 1, rows: [request] } : { rowCount: 0, rows: [] };
      }
      if (/INSERT INTO hr_workers/.test(text)) return { rowCount: 1, rows: [{ id: 99 }] };
      return { rowCount: 0, rows: [] };
    },
    release() { log.push({ text: 'RELEASE', params: [] }); },
  };
  return { log, connect: async () => client, query: client.query };
}

test('只有啟用中的菲律賓仲介員工可以審核', () => {
  assert.equal(canReviewWorkerRequests({ role: 'agency', agency_type: 'philippines', agency_id: 7 }), true);
  assert.equal(canReviewWorkerRequests({ role: 'agency', agency_type: 'taiwan', agency_id: 7 }), false);
  assert.equal(canReviewWorkerRequests({ role: 'agency', agency_type: 'philippines', agency_id: null }), false);
  assert.equal(canReviewWorkerRequests({ role: 'admin', agency_type: 'philippines', agency_id: 7 }), false);
  assert.equal(canReviewWorkerRequests({ role: 'worker' }), false);
  assert.equal(canReviewWorkerRequests(null), false);
});

test('審核動作驗證編號與核准／退回', () => {
  assert.deepEqual(normalizeWorkerRequestAction({ id: '12', action: 'approve' }), { id: 12, action: 'approve' });
  assert.deepEqual(normalizeWorkerRequestAction({ id: 3, action: 'reject' }), { id: 3, action: 'reject' });
  assert.equal(normalizeWorkerRequestAction({ id: 0, action: 'approve' }).error, 'id_invalid');
  assert.equal(normalizeWorkerRequestAction({ id: 'x', action: 'approve' }).error, 'id_invalid');
  assert.equal(normalizeWorkerRequestAction({ id: 2, action: 'delete' }).error, 'action_invalid');
  assert.equal(normalizeWorkerRequestAction(null).error, 'id_invalid');
});

test('審核清單只顯示姓名、信箱與登入方式，不洩漏 LINE 識別碼', () => {
  const row = publicWorkerRequest({ id: '4', display_name: ' Ana ', email: 'a@b.c', line_user_id: 'U123', created_at: '2026-12-01' });
  assert.deepEqual(row, { id: 4, name: 'Ana', email: 'a@b.c', login: 'line', createdAt: '2026-12-01' });
  assert.equal(publicWorkerRequest({ id: 1, display_name: '', email: '', line_user_id: null }).login, 'google');
  assert.ok(!JSON.stringify(row).includes('U123'));
});

test('清單與人數只查這間仲介的待審申請', async () => {
  const calls = [];
  const db = { async query(sql, params) { calls.push({ sql, params }); return { rows: [{ id: 1, display_name: 'A', email: '', line_user_id: null, total: 3 }] }; } };
  assert.equal((await listPendingWorkerRequests(db, 7)).length, 1);
  assert.equal(await countPendingWorkerRequests(db, 7), 3);
  for (const call of calls) { assert.deepEqual(call.params, [7]); assert.match(call.sql, /role IS NULL AND requested_role='worker' AND requested_agency_id=\$1/); }
});

test('核准：建立工作者、會員變成工作者並綁定仲介', async () => {
  const pool = fakePool();
  const result = await approveWorkerRequest(pool, { memberId: 5, agencyId: 7 });
  assert.equal(result.workerId, 99);
  assert.equal(result.agency.name, 'Manila Agency');
  const texts = pool.log.map(item => item.text);
  assert.equal(texts[0], 'BEGIN');
  assert.ok(texts.includes('COMMIT'));
  assert.ok(!texts.includes('ROLLBACK'));
  assert.equal(texts.at(-1), 'RELEASE');
  const insert = pool.log.find(item => /INSERT INTO hr_workers/.test(item.text));
  assert.equal(insert.params[2], 7);
  const update = pool.log.find(item => /UPDATE hr_members SET role='worker'/.test(item.text));
  assert.deepEqual(update.params, [5, 99]);
  assert.match(update.text, /requested_agency_id=NULL/);
});

test('核准：別家機構或已處理的申請一律找不到，且不寫入', async () => {
  const other = fakePool();
  assert.deepEqual(await approveWorkerRequest(other, { memberId: 5, agencyId: 8 }), { error: 'not_found' });
  const gone = fakePool({ request: null });
  assert.deepEqual(await approveWorkerRequest(gone, { memberId: 5, agencyId: 7 }), { error: 'not_found' });
  assert.ok(gone.log.some(item => item.text === 'ROLLBACK'));
  assert.ok(!gone.log.some(item => /INSERT INTO hr_workers|UPDATE hr_members/.test(item.text)));
  const wrongId = fakePool();
  assert.deepEqual(await approveWorkerRequest(wrongId, { memberId: 6, agencyId: 7 }), { error: 'not_found' });
});

test('核准：機構已停用時不能核准', async () => {
  const pool = fakePool({ agencyActive: false });
  assert.deepEqual(await approveWorkerRequest(pool, { memberId: 5, agencyId: 7 }), { error: 'agency_inactive' });
  assert.ok(!pool.log.some(item => /INSERT INTO hr_workers|UPDATE hr_members/.test(item.text)));
});

test('退回：移除申請人並放開指定人欄位；不是自己的申請找不到', async () => {
  const pool = fakePool();
  const result = await rejectWorkerRequest(pool, { memberId: 5, agencyId: 7 });
  assert.equal(result.member.id, 5);
  assert.ok(pool.log.some(item => /DELETE FROM hr_members/.test(item.text) && item.params[0] === 5));
  assert.ok(pool.log.some(item => item.text === 'COMMIT'));
  const gone = fakePool();
  assert.deepEqual(await rejectWorkerRequest(gone, { memberId: 5, agencyId: 8 }), { error: 'not_found' });
  assert.ok(!gone.log.some(item => /DELETE FROM hr_members/.test(item.text)));
});

test('工作起點：菲律賓仲介有新進工作者時排第一，台灣仲介不受影響', () => {
  const base = { role: 'agency', agencyType: 'philippines', agencyId: 7, jobOrders: [], workers: [], agencyProfileGaps: [], requirements: [{ status: 'submitted' }] };
  const task = workspaceTasks({ ...base, pendingWorkerRequests: 2 });
  assert.equal(task.tab, 'agencyEmployer');
  assert.equal(task.count, 2);
  assert.equal(task.countLabel, '位新進工作者待審核');
  assert.equal(workspaceTasks({ ...base, pendingWorkerRequests: 0 }).tab, 'documents');
  assert.notEqual(workspaceTasks({ ...base, agencyType: 'taiwan', pendingWorkerRequests: 2 }).title, '審核新進工作者');
});

test('導覽提到審核新進工作者', () => {
  const step = TOURS.agency_philippines.find(item => item.target === '[data-tour="tab-agencyEmployer"]');
  assert.match(step.body.zh, /核准或退回/);
  assert.match(step.body.en, /approve or decline/i);
});

test('每個錯誤訊息與畫面文字都有英文，姓名確認視窗也能翻譯', async () => {
  for (const message of Object.values(WORKER_REQUEST_ERRORS)) assert.ok(PH_REVIEW_EN[message], message);
  const source = await read('../src/components/HrAgencyWorkerRequests.jsx') + await read('../src/lib/hr-workflow.js');
  for (const zh of Object.keys(PH_REVIEW_EN)) assert.ok(source.includes(zh) || Object.values(WORKER_REQUEST_ERRORS).includes(zh) || /操作失敗|請從本站|無法讀取新進/.test(zh) || (await read('../src/app/api/hr/agency-worker-requests/route.js')).includes(zh), `未使用的翻譯：${zh}`);
  assert.match(translatePhReviewPattern('核准「Ana」成為你的工作者？核准後對方可以開始填寫履歷與上傳文件。'), /^Approve "Ana" as your worker\?/);
  assert.match(translatePhReviewPattern('退回「Ana」的申請？對方的註冊會被移除並收到通知，之後可重新註冊。'), /^Decline the request from "Ana"/);
  assert.equal(translatePhReviewPattern('別的句子'), null);
});

test('路由與畫面接上：同源檢查、只允許菲律賓仲介、列表接進工作者資料分頁', async () => {
  const route = await read('../src/app/api/hr/agency-worker-requests/route.js');
  assert.match(route, /requestIsSameOrigin\(request\)/);
  assert.match(route, /canReviewWorkerRequests\(principal\)/);
  assert.match(route, /notifyApplicationRejected/);
  assert.match(route, /recordAgencyAction/);
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /\{!editingEmployer && <HrAgencyWorkerRequests key=\{scopedKey\('worker-requests'\)\} agencyId=\{scopedAgencyId\} onChanged=\{handlers\.refresh\} \/>\}/);
  const api = await read('../src/app/api/hr/route.js');
  assert.match(api, /pendingWorkerRequests/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  describeEmployerOperation, describeEmployerDocument, employerLogAudience, isEmployerRelatedType, normalizeEmployerLogFilters, shapeEmployerLogRow,
} from '../src/lib/hr-employer-log-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('雇主自己建立需求單、挑選工作者會被描述', () => {
  assert.deepEqual(describeEmployerOperation({ method: 'POST', type: 'job-order', name: '家庭看護' }), { action: 'create', zh: '建立了需求單「家庭看護」', en: 'Created a job order "家庭看護"' });
  assert.equal(describeEmployerOperation({ method: 'POST', type: 'job-order-employer-candidate', name: 'Ana' }).zh, '挑選了工作者「Ana」');
});

test('管理者或仲介代雇主操作時，敘述會註明代雇主；指定等本來就不是雇主做的操作不加', () => {
  const pick = describeEmployerOperation({ method: 'POST', type: 'job-order-employer-candidate', name: 'Ana', onBehalf: true });
  assert.equal(pick.zh, '代雇主挑選了工作者「Ana」');
  assert.equal(pick.en, 'Picked worker "Ana" on the employer\'s behalf');
  const hire = describeEmployerOperation({ method: 'PATCH', type: 'job-order-candidate-interview', body: { status: 'passed' }, name: 'Ana', onBehalf: true });
  assert.equal(hire.zh, '代雇主錄用了「Ana」');
  assert.equal(describeEmployerOperation({ method: 'POST', type: 'job-order-candidate', name: 'Ana', onBehalf: true }).zh, '指定了工作者「Ana」');
});

test('面試結果三種狀態，其他狀態不記錄', () => {
  const run = status => describeEmployerOperation({ method: 'PATCH', type: 'job-order-candidate-interview', body: { status }, name: 'Ana' });
  assert.equal(run('scheduled').zh, '安排了面試（Ana）');
  assert.equal(run('rejected').zh, '未錄用「Ana」');
  assert.equal(run('whatever'), null);
});

test('雇主資料的建立、編輯、停用、刪除', () => {
  assert.equal(describeEmployerOperation({ method: 'POST', type: 'employer' }).action, 'create');
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'employer', body: { name: 'A' } }).action, 'edit');
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'employer', body: { status: 'inactive' } }).action, 'disable');
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'employer', body: { active: true } }).action, 'enable');
  assert.equal(describeEmployerOperation({ method: 'DELETE', type: 'employer' }).action, 'delete');
});

test('不相關的操作不會被記錄', () => {
  assert.equal(isEmployerRelatedType('worker'), false);
  assert.equal(describeEmployerOperation({ method: 'PATCH', type: 'worker', body: { name: 'x' } }), null);
});

test('文件上傳與刪除', () => {
  assert.equal(describeEmployerDocument({ name: '核准函', nameEn: 'Approval letter', filename: 'a.pdf' }).en, 'Uploaded document "Approval letter" (a.pdf)');
  assert.equal(describeEmployerDocument({ deleted: true, name: '核准函' }).action, 'delete');
});

test('只有雇主本人與系統管理者看得到，其他身分看不到', () => {
  assert.equal(employerLogAudience({ role: 'employer', employer_id: 5 }, { id: 5 }), 'self');
  assert.equal(employerLogAudience({ role: 'employer', employer_id: 5 }, { id: 6 }), null);
  assert.equal(employerLogAudience({ role: 'admin' }, { id: 6 }), 'staff');
  for (const role of ['agency', 'worker', 'training_center']) assert.equal(employerLogAudience({ role, agency_id: 1 }, { id: 5 }), null);
});

test('雇主本人看不到操作人員姓名，系統管理者看得到', () => {
  const row = { id: 1, employer_id: 5, employer_name: '高高', actor_role: 'agency', actor_name: '王小明', action: 'pick', summary_zh: 'x', summary_en: 'y', created_at: 'z' };
  assert.equal(shapeEmployerLogRow(row, 'employer').actor_name, '');
  assert.equal(shapeEmployerLogRow(row, 'admin').actor_name, '王小明');
});

test('篩選條件只接受正整數編號', () => {
  assert.deepEqual(normalizeEmployerLogFilters(new URLSearchParams('employerId=7&q=%20abc&before=9')), { employerId: 7, q: 'abc', beforeId: 9 });
  assert.deepEqual(normalizeEmployerLogFilters(new URLSearchParams('employerId=-1&before=x')), { employerId: null, q: '', beforeId: null });
});

test('接線：寫入點、API、分頁與管理畫面都已接上', () => {
  assert.match(read('src/lib/hr-audit.js'), /prepareEmployerLog\(request, method\)/);
  assert.match(read('src/lib/hr-migrations.js'), /'employer-log'/);
  assert.match(read('src/auth.js'), /recordEmployerLogin/);
  assert.match(read('src/lib/hr-workspace-routes.js'), /if \(role === 'employer'\) return \['process', 'agencyEmployer', 'activityLog', 'basic'\];/, '雇主操作紀錄收在更多');
  assert.match(read('src/components/HrMemberPortal.jsx'), /activeWorkspaceTab==='activityLog'&&data\.role==='employer'&&<HrEmployerActivityLog self\/>/);
  // 第二輪第 14 項：雇主紀錄只剩一份實作，管理頁的雇主來源也用 HrEmployerActivityLog。
  assert.match(read('src/components/HrAdminActivityLog.jsx'), /<HrEmployerActivityLog variant="panel" \/>/);
  assert.doesNotMatch(read('src/components/HrManagement.jsx'), /HrEmployerAuditLog/);
  const api = read('src/app/api/hr/employer-log/route.js');
  assert.match(api, /principal\?\.role === 'employer'/);
  assert.match(api, /status: 403/);
});

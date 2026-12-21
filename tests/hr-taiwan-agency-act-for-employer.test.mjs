import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeAgencyOperation } from '../src/lib/hr-agency-audit-core.js';
import { describeEmployerOperation, isEmployerRelatedType } from '../src/lib/hr-employer-log-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('台灣仲介代雇主建立需求單：allow 放行且驗證雇主所屬機構（跨機構擋）', () => {
  const src = read('src/app/api/hr/_post/job-orders.js');
  assert.match(src, /allow: principal => principal\.role === 'employer' \|\| \(principal\.role === 'agency' && principal\.agency_type === 'taiwan'\)/);
  assert.match(src, /onBehalf&&Number\(employerRecord\[0\]\.agency_id\)!==Number\(principal\.agency_id\)/);
  assert.match(src, /只能幫自己機構所屬的雇主建立需求單/);
});

test('編輯／刪除需求單：台灣仲介須通過 canActOnOrder（雇主所屬機構相符）', () => {
  const src = read('src/app/api/hr/route.js');
  assert.match(src, /body\.type==='job-order-update'&&\(principal\.role==='employer'\|\|\(principal\.role==='agency'&&principal\.agency_type==='taiwan'\)\)/);
  assert.match(src, /const orderAgency=principal\.role==='agency'&&principal\.agency_type==='taiwan'/);
  // 編輯與刪除各一處 canActOnOrder 檢查
  assert.ok((src.match(/canActOnOrder\(principal,\{employerId:order\.rows\[0\]\.employer_id,employerAgencyId:order\.rows\[0\]\.agency_id\}\)/g) || []).length >= 2);
});

test('雇主操作紀錄：台灣仲介只能看所屬雇主', () => {
  const src = read('src/app/api/hr/employer-log/route.js');
  assert.match(src, /principal\.agency_type === 'taiwan'/);
  assert.match(src, /SELECT id FROM hr_employers WHERE id=\$1 AND agency_id=\$2/);
  assert.match(src, /只能查看自己機構所屬雇主的操作紀錄/);
});

test('代操作紀錄：仲介操作紀錄與雇主操作紀錄都標明代雇主', () => {
  const created = describeAgencyOperation({ method: 'POST', type: 'job-order', body: { jobType: '家庭看護' }, created: { job_type: '家庭看護' } });
  assert.match(created.zh, /代雇主建立了需求單/);
  const edited = describeAgencyOperation({ method: 'PATCH', type: 'job-order-update', name: '王小明的家庭看護' });
  assert.match(edited.zh, /代雇主修改了需求單/);
  const deleted = describeAgencyOperation({ method: 'DELETE', type: 'job-order', name: '王小明的家庭看護' });
  assert.match(deleted.zh, /代雇主刪除了需求單/);
  assert.ok(isEmployerRelatedType('job-order-update'));
  const log = describeEmployerOperation({ method: 'PATCH', type: 'job-order-update', onBehalf: true });
  assert.match(log.zh, /^代雇主修改了需求單/);
});

test('前端代操作入口與標示', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /代雇主操作/);
  assert.match(tabs, /正在幫雇主「\{actEmployer\.name\}」操作/);
  assert.match(portal, /mode="member"/);
  assert.match(portal, /submitOrderForEmployer/);
  const records = read('src/components/HrMemberAgencyRecords.jsx');
  assert.match(records, /onAct/);
  assert.match(records, /代操作/);
});

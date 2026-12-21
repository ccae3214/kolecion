import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workspace = read('src/components/HrAdminAgencyWorkspace.jsx');

test('管理員台灣工作區「需求與配對」分頁有代雇主操作面板（菲律賓工作區沒有）', () => {
  assert.match(workspace, /activeTab === 'matching' && isTaiwan &&/);
  assert.match(workspace, /<h2>代雇主操作<\/h2>/);
  assert.match(workspace, /正在幫雇主「\{actEmployer\.name\}」操作，請確認雇主已同意。/);
  // 只選得到該機構雇主（own.employers 已依 agency_id 過濾）
  assert.match(workspace, /own\.employers\.find\(item => Number\(item\.id\) === Number\(actEmployerId\)\)/);
  assert.match(workspace, /own\.jobOrders\.filter\(order => Number\(order\.employer_id\) === Number\(actEmployer\.id\)\)/);
});

test('面板共用成員端表單元件，不複製一份', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /export function EmployerOrderForm\(/);
  assert.match(portal, /export function canEditEmployerOrder\(/);
  assert.match(workspace, /import \{ PortalStyles, EmployerOrderForm, canEditEmployerOrder, focusOrderField \} from '@\/components\/HrMemberPortal'/);
  assert.match(workspace, /<EmployerOrderForm data=\{\{ \.\.\.data, employers: \[actEmployer\]/);
  assert.match(workspace, /canEditEmployerOrder\(order, data\.orderRoutes \|\| \[\], data\.orderCandidates \|\| \[\]\)/);
});

test('建立／編輯走管理員既有 API（job-order 與 job-order-update 不開放 admin）', () => {
  // 前端送出的 type
  assert.match(workspace, /type: 'job-order-admin-create', employerId: Number\(employer\.id\)/);
  assert.match(workspace, /type: 'job-order-admin-update', id: order\.id/);
  assert.doesNotMatch(workspace, /type: 'job-order',/);
  assert.doesNotMatch(workspace, /type: 'job-order-update'/);
  // 後端權限現況：admin-create／admin-update 只開放 admin，job-order／job-order-update 不含 admin
  const post = read('src/app/api/hr/_post/job-orders.js');
  assert.match(post, /types: \["job-order-admin-create"\],\s*\n\s*allow: principal => principal\.role === 'admin'/);
  assert.match(post, /allow: principal => principal\.role === 'employer' \|\| \(principal\.role === 'agency' && principal\.agency_type === 'taiwan'\)/);
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /body\.type==='job-order-admin-update'&&principal\.role==='admin'/);
});

test('刪除需求單與雇主活動紀錄：管理員本來就通', () => {
  assert.match(workspace, /fetch\(`\/api\/hr\?id=\$\{order\.id\}&type=job-order`, \{ method: 'DELETE' \}\)/);
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /const orderAdmin=principal\.role==='admin';/);
  assert.match(workspace, /<HrEmployerActivityLog key=\{actEmployer\.id\} employerId=\{actEmployer\.id\} \/>/);
  const log = read('src/app/api/hr/employer-log/route.js');
  assert.match(log, /principal\?\.role === 'admin'/);
});

test('編輯雇主資料用工作區既有 modal、上傳文件跳必要文件分頁', () => {
  assert.match(workspace, /onClick=\{\(\) => beginEmployerEdit\(actEmployer\)\}>編輯雇主資料<\/button>/);
  assert.match(workspace, /type: 'employer', id: editingEmployer\.id, agencyId: agency\.id/);
  assert.match(workspace, /onClick=\{\(\) => setActiveTab\('documents'\)\}>上傳雇主文件<\/button>/);
});

test('雇主資料列表「代操作」切到需求與配對並預選雇主（sessionStorage 記住）', () => {
  assert.match(workspace, /onAct=\{item => \{ setActEmployerId\(String\(item\.id\)\); setActiveTab\('matching'\); \}\}/);
  assert.match(workspace, /hr-agency-workspace-act-employer-\$\{type\}/);
  // 切換機構時清掉代操作雇主，避免選到別間機構的雇主
  assert.match(workspace, /setActEmployerId\(''\); setEditingOrderId\(null\); setActiveTab\('start'\)/);
});

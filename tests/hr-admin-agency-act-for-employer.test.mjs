import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workspace = read('src/components/HrAdminAgencyWorkspace.jsx');
// 分頁內容已抽到共用元件（改版11），面板斷言改看共用檔，管理員專屬接線仍看 workspace。
const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');

test('管理員台灣工作區「需求與配對」分頁有代雇主操作面板（菲律賓工作區沒有）', () => {
  assert.match(tabs, /activeTab === 'matching' &&/);
  assert.match(tabs, /isTaiwan && <ActForEmployerPanel/);
  assert.match(workspace, /mode="admin"/);
  assert.match(tabs, /<h2>代雇主操作<\/h2>/);
  assert.match(tabs, /正在幫雇主「\{actEmployer\.name\}」操作，請確認雇主已同意。/);
  // 只選得到該機構雇主（own.employers 已依 agency_id 過濾，面板再從 employers 裡找）
  assert.match(workspace, /const employers = \(data\?\.employers \|\| \[\]\)\.filter\(item => Number\(item\.agency_id\) === Number\(agencyId\)\)/);
  assert.match(tabs, /employers\.find\(item => Number\(item\.id\) === Number\(act\.employerId\)\)/);
  // 代雇主列表只列這位雇主進行中的需求單（已取消／已錄用額滿不出現）
  assert.match(tabs, /jobOrders\.filter\(order => Number\(order\.employer_id\) === Number\(actEmployer\.id\) && isActiveMatchingOrder\(order, matchingData\.orderAgencies, matchingData\.orderRoutes, matchingData\.orderCandidates\)\)/);
});

test('面板共用成員端表單元件，不複製一份', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  // 表單元件搬到共用分頁檔，成員端 re-export，兩邊用同一份。
  assert.match(tabs, /export function EmployerOrderForm\(/);
  assert.match(tabs, /export function canEditEmployerOrder\(/);
  assert.match(portal, /export \{ EmployerOrderForm, canEditEmployerOrder, focusOrderField \};/);
  assert.match(workspace, /import HrAgencyWorkspaceTabs, \{ agencyWorkspaceTabs, agencyWorkspaceMoreTabs, focusOrderField \} from '@\/components\/HrAgencyWorkspaceTabs'/);
  assert.match(tabs, /<EmployerOrderForm data=\{\{ \.\.\.matchingData, employers: \[actEmployer\]/);
  assert.match(tabs, /canEditEmployerOrder\(order, matchingData\.orderRoutes \|\| \[\], matchingData\.orderCandidates \|\| \[\]\)/);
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

test('刪除需求單與雇主操作紀錄：管理員本來就通', () => {
  assert.match(workspace, /fetch\(`\/api\/hr\?id=\$\{order\.id\}&type=job-order`, \{ method: 'DELETE' \}\)/);
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /const orderAdmin=principal\.role==='admin';/);
  assert.match(tabs, /<HrEmployerActivityLog key=\{actEmployer\.id\} employerId=\{actEmployer\.id\} \/>/);
  const log = read('src/app/api/hr/employer-log/route.js');
  assert.match(log, /principal\?\.role === 'admin'/);
});

test('編輯雇主資料用工作區既有 modal、上傳文件跳必要文件分頁', () => {
  assert.match(tabs, /onClick=\{\(\) => onEditEmployer\(actEmployer\)\}>編輯雇主資料<\/button>/);
  assert.match(workspace, /editEmployer: beginEmployerEdit/);
  assert.match(workspace, /type: 'employer', id: editingEmployer\.id, agencyId: agency\.id/);
  assert.match(tabs, /onClick=\{\(\) => onNavigate\('documents'\)\}>上傳雇主文件<\/button>/);
});

test('雇主資料列表「代操作」切到需求與配對並預選雇主（sessionStorage 記住）', () => {
  assert.match(tabs, /onAct=\{item => \{ act\.onEmployerChange\(String\(item\.id\)\); onNavigate\('matching'\); \}\}/);
  assert.match(workspace, /onEmployerChange: setActEmployerId/);
  assert.match(workspace, /hr-agency-workspace-act-employer-\$\{type\}/);
  // 切換機構時清掉代操作雇主，避免選到別間機構的雇主
  assert.match(workspace, /setActEmployerId\(''\); setEditingOrderId\(null\); setActiveTab\('start'\)/);
});

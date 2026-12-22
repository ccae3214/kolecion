import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { agencyTodayList } from '../src/lib/hr-agency-today.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = n => new Date(Date.now() - n * DAY).toISOString();

const agencyData = (overrides = {}) => ({
  role: 'agency', agencyType: 'taiwan', agencyId: 1,
  cases: [{ id: 9, status: 'open', case_number: 'C-9', worker_name: 'Ana', employer_name: '李家', worker_id: 5, updated_at: daysAgo(10) }],
  jobOrders: [{ id: 3, status: 'open', employer_name: '王家', job_type: '家庭看護', headcount: 1, updated_at: daysAgo(6) }],
  orderAgencies: [{ id: 1, job_order_id: 3, taiwan_agency_id: 1, broker_member_id: 7, created_at: daysAgo(6) }],
  orderRoutes: [], orderCandidates: [],
  applicationSteps: [{ case_id: 9, step_key: 'passport', label: '護照', updated_at: daysAgo(10) }],
  workers: [{ id: 5, name: 'Ana', agency_id: 1 }],
  requirements: [
    { id: 1, worker_id: 5, case_id: 9, name: '護照', status: 'missing', applicable: true },
    { id: 2, worker_id: 5, case_id: 9, name: '體檢報告', status: 'returned', applicable: true },
    { id: 3, worker_id: 5, case_id: 9, name: 'PSA 出生證明', status: 'submitted', applicable: true },
  ],
  tasks: [{ id: 1, case_id: 9, status: 'open' }, { id: 2, case_id: 9, status: 'done' }],
  expiryReminders: [
    { kind: 'medical', workerId: 5, workerName: 'Ana', dueOn: '2026-12-20', daysLeft: -1, overdue: true },
    { kind: 'contract', workerId: 5, workerName: 'Ana', dueOn: '2026-12-28', daysLeft: 7, overdue: false },
  ],
  agencyProfileGaps: [],
  ...overrides,
});

test('改版7：停滯、缺件、到期合成一張「今天要處理」清單，每列有跳轉分頁', () => {
  const { items, stats } = agencyTodayList(agencyData());
  // 第三輪第 14 項去重：同一工作者的停滯／缺件／待審／到期併成一列，問題在 issues。
  const issues = items.flatMap(item => item.issues);
  const kinds = issues.map(item => item.kind);
  assert.ok(kinds.includes('stalled'), '停滯案件在清單裡');
  assert.ok(kinds.includes('missing'), '缺件在清單裡');
  assert.ok(kinds.includes('review'), '待審文件在清單裡');
  assert.ok(kinds.includes('expiry'), '到期事項在清單裡');
  assert.ok(items.every(item => item.tab), '每列都可點進處理（沿用原卡跳轉）');
  assert.equal(issues.find(item => item.kind === 'missing').count, 2, '缺件依工作者分組計數');
  assert.equal(issues.find(item => item.kind === 'missing').tab, 'documents');
  assert.ok(kinds.indexOf('expiry') < kinds.indexOf('stalled'), '逾期到期排在停滯之前');
  assert.deepEqual(stats, { cases: 1, openOrders: 1, interviews: 0, openTasks: 1 }, '統計數字降為標題旁小字');
});

test('改版7：下一步待辦成為清單一列，通用開場與重複的待審不列', () => {
  const scheduled = agencyData({
    cases: [], jobOrders: [{ id: 3, status: 'open', employer_name: '王家', headcount: 1, updated_at: daysAgo(0) }],
    orderCandidates: [{ id: 1, job_order_id: 3, status: 'scheduled' }],
    requirements: [], expiryReminders: [], tasks: [],
  });
  const { items } = agencyTodayList(scheduled);
  assert.equal(items[0].kind, 'next');
  assert.equal(items[0].tab, 'matching');
  const quiet = agencyTodayList(agencyData({ cases: [], jobOrders: [], orderAgencies: [], requirements: [], expiryReminders: [], tasks: [] }));
  assert.deepEqual(quiet.items, [], '沒有待辦時清單為空，不放通用「工作起點」標題列');
  assert.deepEqual(agencyTodayList({ role: 'worker' }).items, [], '非仲介不產生清單');
});

test('改版7：成員端與管理員代入版都用同一張清單卡，三卡舊標題不再同時出現', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes('<HrAgencyWorkspaceTabs mode="member"'), '仲介分頁走共用元件');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.ok(tabs.includes('<HrAgencyToday'), '共用元件的工作起點是今天要處理清單');
  assert.ok(!portal.includes('HrStalledCases'), '卡關案件卡已併入清單');
  assert.ok(!portal.includes('仲介工作摘要'), '角色摘要卡已併入清單（統計降為小字）');
  assert.ok(portal.includes('<MemberRoleHome') && portal.includes('<HrWorkerHomeCards'), '雇主／工作者畫面不變（工人下一步改卡點排序卡）');
  const admin = read('src/components/HrAdminAgencyWorkspace.jsx');
  assert.ok(admin.includes('<HrAgencyWorkspaceTabs') && admin.includes('mode="admin"'), '管理員代入版用同一個共用元件、同一張清單卡');
  assert.ok(!admin.includes('<WorkspaceStart'), '管理員代入版不再只有下一步卡');
  assert.ok(!existsSync(new URL('../src/components/HrStalledCases.jsx', import.meta.url)), '舊卡元件已移除');
  const today = read('src/components/HrAgencyToday.jsx');
  assert.ok(today.includes("title: '今天要處理'") && today.includes("title: 'To handle today'") && today.includes("title: 'Aasikasuhin ngayon'"), '三語文案同步');
});

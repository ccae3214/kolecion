import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isActiveMatchingOrder } from '../src/lib/hr-workflow.js';
import { agencyTodayList } from '../src/lib/hr-agency-today.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 已取消與已錄用（額滿／錄用達需求人數）的需求單不出現在需求與配對；
// 部分錄用還差名額的仍在配對中，保留。案件本身不受影響。
test('isActiveMatchingOrder：已取消、已額滿、錄用達人數排除；部分錄用保留', () => {
  assert.equal(isActiveMatchingOrder({ id: 1, status: 'open', headcount: 1 }, [], [], []), true);
  assert.equal(isActiveMatchingOrder({ id: 2, status: 'cancelled', headcount: 1 }, [], [], []), false);
  assert.equal(isActiveMatchingOrder({ id: 3, status: 'filled', headcount: 1 }, [], [], [{ job_order_id: 3, status: 'passed' }]), false);
  // 狀態還沒更新成 filled，但錄用人數已達需求人數，一樣算配對完成。
  assert.equal(isActiveMatchingOrder({ id: 4, status: 'open', headcount: 1 }, [], [], [{ job_order_id: 4, status: 'passed' }]), false);
  assert.equal(isActiveMatchingOrder({ id: 5, status: 'open', headcount: 2 }, [], [], [{ job_order_id: 5, status: 'passed' }]), true, '還差 1 位，繼續配對');
  assert.equal(isActiveMatchingOrder(null), false);
});

test('今天要推統計：媒合中需求與面試數排除已取消／已錄用', () => {
  const data = {
    role: 'agency', agencyType: 'taiwan', agencyId: 1,
    cases: [], tasks: [], requirements: [], workers: [], employers: [],
    jobOrders: [
      { id: 1, status: 'open', headcount: 1 },
      { id: 2, status: 'cancelled', headcount: 1 },
      { id: 3, status: 'filled', headcount: 1 },
      { id: 4, status: 'open', headcount: 1 },
    ],
    orderAgencies: [], orderRoutes: [],
    orderCandidates: [
      { id: 1, job_order_id: 1, status: 'scheduled' },
      { id: 2, job_order_id: 2, status: 'scheduled' },
      { id: 3, job_order_id: 3, status: 'passed' },
      { id: 4, job_order_id: 4, status: 'passed' },
    ],
  };
  const { stats } = agencyTodayList(data, []);
  assert.equal(stats.openOrders, 1);
  assert.equal(stats.interviews, 1);
});

test('各需求與配對入口都套用 isActiveMatchingOrder 排除', async () => {
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  // 台灣派工、菲律賓路線（成員端與管理員代入版共用）、代雇主操作列表。
  assert.ok((tabs.match(/isActiveMatchingOrder\(order, matchingData\.orderAgencies, matchingData\.orderRoutes, matchingData\.orderCandidates\)/g) || []).length >= 5);
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("useListMemoryState('member-employer-orders-progress-v2','active')"), '雇主我的需求預設進行中');
  const management = await read('../src/components/HrManagement.jsx');
  assert.ok(management.includes("useListMemoryState('admin-orders-status','active')"), '管理員媒合需求單預設進行中');
  assert.ok(management.includes('<option value="hired">已錄用'), '管理員可切換查已錄用');
  assert.ok(management.includes('<option value="cancelled">已取消'), '管理員可切換查已取消');
});

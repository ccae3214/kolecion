import assert from 'node:assert/strict';
import test from 'node:test';
import { HR_MEMBER_ROLES, HR_ROLES, isSystemAdminPrincipal, memberTypeLabel, roleName } from '../src/lib/hr-roles.js';

// 第一性審查第 12 項：角色單一事實來源。
test('角色集合與名稱', () => {
  assert.deepEqual([...HR_ROLES], ['worker', 'employer', 'agency', 'training_center']);
  assert.ok(HR_MEMBER_ROLES.has('system_admin'));
  assert.equal(roleName('agency'), '仲介機構員工');
  assert.equal(roleName('admin'), '系統管理者');
  assert.equal(roleName('system_admin'), '系統管理者');
});

test('系統管理者三種表示法都認', () => {
  assert.ok(isSystemAdminPrincipal({ role: 'system_admin' }));
  assert.ok(isSystemAdminPrincipal({ role: 'admin' }));
  assert.ok(isSystemAdminPrincipal({ role: 'agency', admin_scope: 'system' }));
  assert.ok(!isSystemAdminPrincipal({ role: 'agency', admin_scope: 'agency' }));
  assert.ok(!isSystemAdminPrincipal(null));
});

test('會員類型標籤', () => {
  assert.equal(memberTypeLabel({ role: 'agency', agency_type: 'taiwan' }), '台灣仲介');
  assert.equal(memberTypeLabel({ role: 'agency', admin_scope: 'agency' }), '仲介管理者');
  assert.equal(memberTypeLabel({ role: 'worker' }), '工作者');
  assert.equal(memberTypeLabel({ role: null }), '待管理者指派');
});

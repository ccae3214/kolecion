import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');
test('返回管理回到剛剛的工作區與分頁', async () => {
  const mgmt = await read('../src/components/HrManagement.jsx');
  assert.match(mgmt, /sessionStorage\.setItem\('hr-admin-active'/);
  assert.match(mgmt, /sessionStorage\.getItem\('hr-admin-active'\)/);
  const ws = await read('../src/components/HrAdminAgencyWorkspace.jsx');
  assert.match(ws, /hr-agency-workspace-tab-/);
  assert.match(ws, /hr-agency-workspace-agency-/);
});

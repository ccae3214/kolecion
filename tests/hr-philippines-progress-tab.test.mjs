import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('菲律賓仲介工作區有進度管理分頁', async () => {
  const src = await readFile(new URL('../src/components/HrAgencyWorkspaceTabs.jsx', import.meta.url), 'utf8');
  assert.match(src, /\['progressManage', '進度管理', Route\]/);
  assert.match(src, /activeTab === 'progressManage' && isAdmin && !isTaiwan/);
  assert.match(src, /進度安排/);
});

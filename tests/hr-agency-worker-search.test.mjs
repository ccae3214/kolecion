import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const jsx = await readFile(new URL('../src/components/HrMemberAgencyRecords.jsx', import.meta.url), 'utf8');
test('工作者資料有搜尋欄並依姓名等欄位過濾', () => {
  assert.match(jsx, /ariaLabel="搜尋工作者"/); // 第三輪第 12 項：共用 SearchBar
  assert.match(jsx, /item\.name, item\.nationality, item\.job_preference, item\.email, item\.phone/);
  assert.match(jsx, /rows=\{workers\}/);
});

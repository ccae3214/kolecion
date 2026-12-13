import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('會員列表的所屬仲介只顯示自己的機構，不顯示合作仲介名稱', () => {
  const management = read('../src/components/HrManagement.jsx');
  assert.ok(!/合作台灣仲介|related_taiwan_agencies|尚無案件關聯的台灣仲介/.test(management));
  const api = read('../src/app/api/hr/route.js');
  assert.ok(!/related_taiwan_agencies/.test(api), 'API 也不再送出合作仲介名稱');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const jsx = await readFile(new URL('../src/components/HrManagement.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/components/HrManagement.module.css', import.meta.url), 'utf8');
test('已核准綠色、退件紅色', () => {
  assert.match(jsx, /value==='approved'\?styles\.statusOpen:value==='returned'\?styles\.statusDanger/);
  assert.match(css, /\.statusDanger\{background:#fdecea;color:#c0392b\}/);
  assert.match(jsx, /drawerTaskApproved/);
  assert.match(jsx, /drawerTaskReturned/);
});

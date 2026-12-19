import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const css = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.module.css', import.meta.url), 'utf8');
test('仲介工作區有桌機版分頁列，手機版底部菜單保留', () => {
  assert.match(css, /@media \(min-width: 721px\)/);
  assert.match(css, /position: sticky;\s+top: 76px/);
  assert.match(css, /grid-template-columns: repeat\(auto-fit, minmax\(120px, 1fr\)\)/);
  assert.match(css, /@media \(max-width: 720px\)/);
});

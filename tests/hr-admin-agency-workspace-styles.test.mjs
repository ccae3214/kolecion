import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const jsx = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.module.css', import.meta.url), 'utf8');

test('仲介工作區自己掛 PortalStyles，hr-member 樣式才會載入', () => {
  assert.match(jsx, /import \{ PortalStyles(, [^}]+)? \} from '@\/components\/HrMemberPortal'/);
  assert.match(jsx, /<PortalStyles\/>/);
});

test('固定菜單選擇器不依賴不存在的祖先屬性', () => {
  assert.doesNotMatch(css, /data-hr-translatable-root/);
  assert.match(css, /\.adminAgencyTabs \{[^}]*position: fixed/);
  assert.match(css, /\.content\{/);
  assert.match(css, /\.adminAgencyWorkspace\{/);
});

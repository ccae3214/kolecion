import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const jsx = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.module.css', import.meta.url), 'utf8');

test('hr-member 樣式由 layout 全域載入一次（hr-portal.css），不再靠元件注入', async () => {
  const layout = await readFile(new URL('../src/app/layout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /import "\.\/hr-portal\.css"/);
  const portalCss = await readFile(new URL('../src/app/hr-portal.css', import.meta.url), 'utf8');
  assert.match(portalCss, /\.hr-member-shell \.hr-member-card td\{[^}]*overflow-wrap:anywhere/);
  assert.doesNotMatch(portalCss, /\.hr-member-card td\{[^}]*white-space:nowrap/);
});

test('分頁列選擇器不依賴不存在的祖先屬性，手機置頂不疊底部導航', () => {
  assert.doesNotMatch(css, /data-hr-translatable-root/);
  assert.match(css, /\.adminAgencyTabs \{[^}]*position:sticky/);
  assert.doesNotMatch(css, /bottom:calc\(62px/);
  assert.match(css, /\.content\{/);
  assert.match(css, /\.adminAgencyWorkspace\{/);
});

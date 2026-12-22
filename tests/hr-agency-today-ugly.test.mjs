import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// 2026-12-22 使用者截圖：管理員代入菲律賓仲介工作區「今天要處理」整列深綠磚塊、
// 底部兩排導航疊在一起、標題區佔半屏。根因是 PortalStyles 通用主按鈕規則
// 「.hr-member-shell .hr-member-card button」（2 class + 1 元素）權重高過
// HrAgencyToday.module.css 的單一 class .row。
test('今天要處理列樣式權重高過 hr-member-card 通用綠底按鈕規則', () => {
  const css = read('src/components/HrAgencyToday.module.css');
  assert.match(css, /\.card \.list li \.row\{[^}]*background:#fff[^}]*color:#1b2b26/);
  assert.match(css, /\.card \.list li \.row-missing\{border-left-color:/);
  assert.match(css, /\.card button\.more\{[^}]*background:#fff/);
  assert.match(css, /\.card \.issueActions button\.issueAction\{[^}]*background:#fff/);
  const jsx = read('src/components/HrAgencyToday.jsx');
  assert.match(jsx, /styles\[`row-\$\{item\.kinds\[0\]\}`\]/);
});

test('使用導覽按鈕在卡片裡也是次要樣式，不變綠色大按鈕', () => {
  const css = read('src/components/HrJourney.module.css');
  assert.match(css, /div\.helpRow button\.helpBtn\{[^}]*background:#fff[^}]*color:#176b54/);
});

test('代入工作區手機分頁列置頂 sticky，不再跟管理員底部導航疊兩排', () => {
  const css = read('src/components/HrAdminAgencyWorkspace.module.css');
  const mobile = css.slice(css.indexOf('@media (max-width: 720px)'), css.indexOf('/* 桌機版'));
  assert.match(mobile, /\.adminAgencyTabs \{\s*order:1;\s*position:sticky;/);
  assert.doesNotMatch(mobile, /bottom:calc\(62px/);
  assert.match(mobile, /\.adminAgencyWorkspace > section\{order:2\}/);
});

test('代入工作區頁首壓成一列，shell 不帶整頁留白', () => {
  const css = read('src/components/HrAdminAgencyWorkspace.module.css');
  assert.match(css, /\.adminAgencyWorkspace\{padding:0;background:none/);
  assert.match(css, /\.agencyHeader\{position:static/);
  const jsx = read('src/components/HrAdminAgencyWorkspace.jsx');
  assert.match(jsx, /hr-member-header \$\{styles\.agencyHeader\}/);
});

test('管理頁工作區標題區壓縮', () => {
  const jsx = read('src/components/HrManagement.jsx');
  assert.match(jsx, /active==='workspaces'\?' '\+styles\.pageHeadingCompact/);
  const css = read('src/components/HrManagement.module.css');
  assert.match(css, /\.pageHeadingCompact \.subtitle\{display:none\}/);
});

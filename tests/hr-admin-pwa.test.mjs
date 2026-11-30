import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 系統管理列表的 PWA 檢視：安裝成 App 後的方向、狀態列顏色、名稱、平板與瀏海。
test('manifest 不鎖直向：平板與橫放才看得到欄位多的管理列表', async () => {
  const manifest = JSON.parse(await read('../public/manifest.json'));
  assert.equal(manifest.orientation, undefined);
});

test('狀態列顏色和管理介面的綠色一致（manifest 與 layout 相同）', async () => {
  const manifest = JSON.parse(await read('../public/manifest.json'));
  const layout = await read('../src/app/layout.jsx');
  assert.equal(manifest.theme_color, '#176f5b');
  assert.ok(layout.includes('<meta name="theme-color" content="#176f5b" />'));
});

test('App 名稱含中英文（manifest 不能隨語言切換，所以兩種都放）', async () => {
  const manifest = JSON.parse(await read('../public/manifest.json'));
  const layout = await read('../src/app/layout.jsx');
  for (const name of [manifest.name, manifest.short_name]) assert.ok(/[\u4e00-\u9fff]/.test(name) && /Kolecion/.test(name), name);
  assert.ok(layout.includes('title: "克雷迅 Kolecion"'), 'iPhone 桌面圖示名稱');
});

test('平板寬度（721–1024px）系統管理的列表改用卡片，不用寬表格', async () => {
  const css = await read('../src/components/HrManagement.module.css');
  const block = css.slice(css.indexOf('@media(min-width:721px) and (max-width:1024px)'));
  assert.ok(block.startsWith('@media(min-width:721px) and (max-width:1024px)'));
  assert.ok(block.slice(0, 400).includes('.desktopRecordTable{display:none}'));
  assert.ok(block.slice(0, 400).includes('.mobileRecords{display:grid;'));
});

test('橫放時左右安全區：底部選單、頁首、桌機側邊欄都留出瀏海', async () => {
  const css = await read('../src/components/hr-admin-mobile-nav.css');
  assert.ok(css.includes('padding-left: max(8px, env(safe-area-inset-left, 0px))'));
  assert.ok(css.includes('padding-right: max(8px, env(safe-area-inset-right, 0px))'));
  assert.ok(css.includes('right: max(12px, env(safe-area-inset-right, 0px))'));
  assert.ok(css.includes('margin-left: calc(248px + env(safe-area-inset-left, 0px))'), '桌機版主內容要跟著側邊欄一起讓出左邊安全區');
});

test('卡片列表（手機、平板）：外層面板不再有邊框，避免框中有框', async () => {
  const css = await read('../src/components/HrManagement.module.css');
  const block = css.slice(css.indexOf('@media(max-width:1024px){\n  .panel:has(.mobileRecords)'));
  assert.ok(block.startsWith('@media(max-width:1024px){'), '找不到卡片列表的面板規則');
  const rules = block.slice(0, block.indexOf('\n}\n'));
  assert.ok(rules.includes('.panel:has(.mobileRecords){border:0;'));
  assert.ok(rules.includes('box-shadow:none'));
  assert.ok(rules.includes('.panel:has(.mobileRecords) .mobileRecords{padding:0}'));
  // 每筆資料自己的卡片框要保留
  assert.ok(css.includes('.mobileRecordCard{min-width:0;padding:14px;border:1px solid var(--line)'));
});


// 網站縮圖：favicon 是「克」字圖示（不是 Vite 預設的閃電），分享預覽圖 1200x630 並在 layout 設定。
test('網站縮圖：favicon 與分享預覽圖存在，layout 有設定 og:image 與 twitter 卡片', async () => {
  const favicon = await read('../public/favicon.svg');
  assert.ok(!favicon.includes('#863bff'), 'favicon 不能是 Vite 預設的紫色閃電');
  assert.ok(favicon.includes('#ffffff') && favicon.includes('<path'));
  const { readFile: rf } = await import('node:fs/promises');
  const png = await rf(new URL('../public/og-image.png', import.meta.url));
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  const layout = await read('../src/app/layout.jsx');
  assert.ok(layout.includes('"/og-image.png"'));
  assert.ok(layout.includes('summary_large_image'));
  assert.ok(/Kolecion/.test(layout.slice(layout.indexOf('siteTitle'))), '縮圖標題含英文');
});

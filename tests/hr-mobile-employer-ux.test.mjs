import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { REGISTRATION_EN } from '../src/lib/hr-translations-registration.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('底部分頁：捲動位置會標在 nav 上，CSS 依此畫出 ‹ › 提示', async () => {
  const js = await read('../src/components/HrMemberNavScroll.jsx');
  assert.match(js, /nav\.dataset\.moreStart/);
  assert.match(js, /nav\.dataset\.moreEnd/);
  assert.match(js, /addEventListener\('scroll', edges/);
  assert.match(js, /removeEventListener\('scroll', edges/);
  const css = await read('../src/components/hr-member-mobile-nav.css');
  assert.match(css, /\[data-more-end="true"\]::after/);
  assert.match(css, /\[data-more-start="true"\]::before/);
  assert.match(css, /pointer-events: none;/);
});

test('手機字體下限：內文 13.5、標籤 12.5、<small> 12.5、底部分頁 12.5', async () => {
  const css = await read('../src/components/hr-member-mobile-nav.css');
  assert.match(css, /body \.hr-member-shell small \{ font-size: 12\.5px; \}/);
  assert.match(css, /nav\.workspace-tabs button \{ font-size: 12\.5px; \}\n\}/);
  assert.match(css, /body \.hr-member-shell \.worker-form label[^{]*\{ font-size: 13\.5px; \}/);
  assert.match(css, /body \.hr-member-shell \.orders-eyebrow[^{]*\{ font-size: 12px; \}/);
});

test('字體下限用到的選擇器都還存在於會員頁樣式（改名後會提醒更新）', async () => {
  const css = await read('../src/components/hr-member-mobile-nav.css');
  const portal = await read('../src/components/HrMemberPortal.jsx') + await read('../src/components/HrPortalStyles.jsx');
  const start = css.indexOf('手機字體下限');
  const end = css.indexOf('手機底部分頁：左邊');
  const block = css.slice(start, end);
  const selectors = [...block.matchAll(/^body (\.hr-member-shell[^,{]*)[,{ ]/gm)].map(match => match[1].trim());
  assert.ok(selectors.length > 40);
  for (const selector of selectors) assert.ok(portal.includes(selector), `會員頁樣式找不到：${selector}`);
});

test('需求單的選填欄位收合：建立與編輯表單都用，手機預設收起', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx') + await read('../src/components/HrPortalStyles.jsx');
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  // 建立表單在共用分頁元件、編輯表單在成員端，兩處都用 OptionalFields。
  assert.equal(((portal + tabs).match(/<OptionalFields title="預計月薪、工作天數、發文日（選填）"/g) || []).length, 2);
  assert.match(portal, /\.optional-fields-body\{grid-template-columns:1fr\}/);
  const fields = await read('../src/components/HrEmployerFields.jsx');
  assert.match(fields, /export function OptionalFields/);
  assert.match(fields, /matchMedia\('\(max-width: 700px\)'\)/);
  assert.ok(REGISTRATION_EN['預計月薪、工作天數、發文日（選填）']);
});

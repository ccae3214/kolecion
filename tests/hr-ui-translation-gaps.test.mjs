import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UI_GAPS_EN } from '../src/lib/hr-translations-ui-gaps.js';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('補漏的英文字串沒有殘留中文', () => {
  for (const [zh, en] of Object.entries(UI_GAPS_EN)) assert.doesNotMatch(en, /[\u4e00-\u9fff]/, zh);
});

test('每個中文鍵都仍出現在畫面程式裡（改了文案要同步改字典）', () => {
  const dir = new URL('../src/components/', import.meta.url);
  const source = fs.readdirSync(dir).filter(name => name.endsWith('.jsx')).map(name => read(`src/components/${name}`)).join('\n');
  for (const zh of Object.keys(UI_GAPS_EN)) assert.ok(source.includes(zh), zh);
});

test('字典已接進 translateHrText', () => {
  assert.ok(read('src/lib/hr-translations.jsx').includes('translated = UI_GAPS_EN[trimmed]'));
});

test('改名前存進資料庫的「工人」文字仍有相容查詢', () => {
  assert.ok(read('src/lib/hr-translations.jsx').includes("trimmed.replaceAll('工人', '工作者')"));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';
import { tlText, pick, copyFor, mapLeaves, nextLanguage, localeFor, isSupportedLanguage, LANGUAGES } from '../src/lib/language.js';

test('支援中文、英文與菲律賓語（tl），語言順序循環', () => {
  assert.deepEqual(LANGUAGES.map(item => item.code), ['zh', 'en', 'tl']);
  assert.ok(isSupportedLanguage('tl'));
  assert.ok(!isSupportedLanguage('fil'));
  assert.equal(nextLanguage('zh'), 'en');
  assert.equal(nextLanguage('en'), 'tl');
  assert.equal(nextLanguage('tl'), 'zh');
  assert.equal(localeFor('tl'), 'fil-PH');
});

test('菲律賓語字典：每一句都有內容、不含中文字、key 是英文', () => {
  const entries = Object.entries(TL_DICTIONARY);
  assert.ok(entries.length > 1500);
  for (const [en, tl] of entries) {
    assert.ok(tl.trim().length > 0, en);
    assert.ok(!/[㐀-鿿]/.test(tl), `${en} => ${tl}`);
    assert.ok(!/[㐀-鿿]/.test(en), en);
  }
});

test('tlText：查得到就翻譯、保留前後空白；查不到退回原英文', () => {
  assert.equal(tlText('Sign out'), TL_DICTIONARY['Sign out']);
  assert.equal(tlText('  Sign out '), `  ${TL_DICTIONARY['Sign out']} `);
  assert.equal(tlText('This sentence is not in the dictionary 12345'), 'This sentence is not in the dictionary 12345');
  assert.equal(tlText(42), 42);
});

test('pick / copyFor / mapLeaves：中文、英文、菲律賓語各取各的', () => {
  assert.equal(pick('zh', '中', 'Cancel'), '中');
  assert.equal(pick('en', '中', 'Cancel'), 'Cancel');
  assert.equal(pick('tl', '中', 'Cancel'), tlText('Cancel'));
  assert.equal(pick('tl', '中', 'Cancel', 'Custom'), 'Custom');
  const copy = { zh: { a: '中' }, en: { a: 'Cancel', list: ['Sign out'], fn: () => 1 } };
  assert.equal(copyFor(copy, 'zh'), copy.zh);
  assert.equal(copyFor(copy, 'en'), copy.en);
  const tl = copyFor(copy, 'tl');
  assert.equal(tl.a, tlText('Cancel'));
  assert.equal(tl.list[0], tlText('Sign out'));
  assert.equal(typeof tl.fn, 'function');
  assert.equal(copyFor(copy, 'tl'), tl, '結果有快取');
  assert.deepEqual(mapLeaves({ x: ['a', { y: 'b' }], n: 1 }, s => s.toUpperCase()), { x: ['A', { y: 'B' }], n: 1 });
});

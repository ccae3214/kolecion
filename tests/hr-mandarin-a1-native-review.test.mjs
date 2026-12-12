import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MANDARIN_A1_TL } from '../src/data/tl-mandarin-a1.js';

const master = JSON.parse(await readFile(new URL('../content/mandarin-a1/vocabulary-master.json', import.meta.url), 'utf8'));

test('中文 A1 詞彙與例句（共 2,000 筆）的菲律賓語審閱狀態都是 native-reviewed', () => {
  assert.equal(master.vocabulary.length, 1000);
  assert.equal(master.examples.length, 1000);
  for (const row of [...master.vocabulary, ...master.examples]) assert.equal(row.reviewStatus, 'native-reviewed', row.id);
  assert.equal(master.counts.vocabularyNativeReviewed, 1000);
  assert.equal(master.counts.examplesNativeReviewed, 1000);
  assert.equal(master.counts.examplesDraftGeneratedNeedsNativeReview, 0);
  assert.equal(master.counts.curatedExamplesDraftNeedsNativeReview, 0);
});

test('審閱紀錄誠實標示：這是 AI 的審閱，不是真人簽核', () => {
  assert.equal(master.review.status, 'native-reviewed');
  assert.equal(master.review.language, 'fil');
  assert.equal(master.review.humanSignOff, false);
  assert.match(master.review.reviewer, /AI/);
  assert.match(master.review.reviewedAt, /^\d{4}-\d{2}-\d{2}$/);
});

test('審閱時發現的菲律賓語錯誤已改正，且不會再出現', () => {
  const values = Object.values(MANDARIN_A1_TL).join('\n');
  assert.doesNotMatch(values, /pang-una/, '序數寫法');
  assert.doesNotMatch(values, /tumutulong sipon/, '流鼻水');
  assert.doesNotMatch(values, /salamat sa pagod mo/, '「辛苦了」的直譯');
  assert.doesNotMatch(values, /piso; dolyar \(sa usapan\)/, '塊是新台幣，不是菲律賓披索');
  assert.doesNotMatch(values, /Pagbabanyo|hindi makadumi$/m);
  assert.equal(MANDARIN_A1_TL['dollar (spoken)'], 'dolyar (NT$, sa usapan)');
  assert.equal(MANDARIN_A1_TL['runny nose'], 'tumutulo ang sipon');
  assert.equal(MANDARIN_A1_TL['the day before yesterday'], 'kamakalawa; noong isang araw');
  assert.equal(MANDARIN_A1_TL['last month'], 'noong nakaraang buwan');
  assert.equal(MANDARIN_A1_TL['Domestic Work'], 'Gawaing Pambahay');
});

test('練習句框：不再出現標示牌前綴或斜線義項，並使用修正後的句型', () => {
  const generated = master.examples.filter(example => example.source === 'generated-vocabulary-practice');
  assert.equal(generated.length, 860);
  for (const example of generated) {
    assert.doesNotMatch(example.tl, /⚠️|\s\/\s/, example.id);
    assert.doesNotMatch(example.en, /⚠️/, example.id);
    assert.match(example.noteEn, /not a natural conversation line/);
  }
  assert.ok(generated.some(example => example.tl.startsWith('Ulitin ninyo pagkatapos ko:')));
  assert.ok(generated.some(example => example.tl.startsWith('Paumanhin po, ano po ang ibig sabihin ng')));
});

test('網站的菲律賓語對照（學習頁用）已同步最新修正', async () => {
  const tlModule = await readFile(new URL('../src/data/tl-mandarin-a1.js', import.meta.url), 'utf8');
  assert.match(tlModule, /Kailangan kong i-renew ang ARC ko/);
  assert.match(tlModule, /Pag-aalaga 2: Pagpapaligo, Pagpunta sa CR, Pagpapalit ng Posisyon at Blood Pressure/);
  assert.match(tlModule, /humingi muna ng paliwanag sa interpreter/);
});

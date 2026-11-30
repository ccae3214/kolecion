import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildToneQuiz, toneOfSyllable, toneQuizAvailable, toneQuizEntries, TONE_QUIZ_COUNT } from '../src/lib/hr-tone-quiz.js';
import { scoreQuiz } from '../src/lib/hr-learning.js';
import { TRAINING_CENTER_EN, translateTrainingCenterPattern } from '../src/lib/hr-translations-training.js';
import units from '../scripts/mandarin-a1/units-01-05.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
// 資料庫裡的詞彙欄位是「中文 | 拼音 | English」（Filipino 另外存），這裡把課程原始資料轉成同樣格式。
const dbVocabulary = unit => unit.vocabulary.split('\n').map(line => line.split(' | ').slice(0, 3).join(' | ')).join('\n');

test('聲調判斷：1～4 聲、輕聲、不是單一音節', () => {
  assert.equal(toneOfSyllable('mā'), 1);
  assert.equal(toneOfSyllable('má'), 2);
  assert.equal(toneOfSyllable('mǎ'), 3);
  assert.equal(toneOfSyllable('mà'), 4);
  assert.equal(toneOfSyllable('ma'), 0);
  assert.equal(toneOfSyllable('nǚ'), 3);
  assert.equal(toneOfSyllable('lǜ'), 4);
  assert.equal(toneOfSyllable('nǐ hǎo'), null, '兩個音節');
  assert.equal(toneOfSyllable('qǐngwèn'), null, '連寫的兩個音節');
  assert.equal(toneOfSyllable("wǎn'ān"), null);
  assert.equal(toneOfSyllable(''), null);
});

test('只用「一個漢字＋一個音節」的詞彙出題，同一個字只出一次', () => {
  const entries = toneQuizEntries('媽 | mā | mother\n請問 | qǐngwèn | excuse me\n他 | tā | he\n她 | tā | she\n媽 | mā | mom\n7-11 | qī | x');
  assert.deepEqual(entries.map(entry => entry.zh), ['媽', '他', '她']);
  assert.equal(entries[0].meaning, 'mother');
  assert.equal(toneQuizAvailable('他 | tā | he\n她 | tā | she\n媽 | mā | mother'), false, '只有一種聲調');
  assert.equal(toneQuizAvailable('媽 | mā | mother\n麻 | má | hemp'), false, '太少');
  assert.equal(toneQuizAvailable('媽 | mā | mother\n麻 | má | hemp\n馬 | mǎ | horse'), true);
  assert.deepEqual(buildToneQuiz('你好 | nǐ hǎo | hello'), []);
});

test('Unit 1 發音與聲調：可以出 5 題，有輕聲選項，答案就是拼音的聲調', () => {
  const vocabulary = dbVocabulary(units[0]);
  assert.equal(toneQuizAvailable(vocabulary), true);
  for (let seed = 1; seed <= 20; seed += 1) {
    const questions = buildToneQuiz(vocabulary, { random: seeded(seed) });
    assert.equal(questions.length, TONE_QUIZ_COUNT);
    assert.equal(new Set(questions.map(q => q.zh)).size, questions.length);
    for (const q of questions) {
      assert.deepEqual(q.options, [1, 2, 3, 4, 0], 'Unit 1 有「嗎 ma」所以有輕聲選項');
      assert.equal(q.answer, toneOfSyllable(q.pinyin));
    }
    const allRight = Object.fromEntries(questions.map((q, i) => [i, q.answer]));
    assert.equal(scoreQuiz(questions, allRight).correct, TONE_QUIZ_COUNT);
  }
  const noNeutral = buildToneQuiz('媽 | mā | mother\n麻 | má | hemp\n馬 | mǎ | horse');
  assert.deepEqual(noNeutral[0].options, [1, 2, 3, 4]);
});

test('畫面：單元頁顯示聽音選聲調，元件裡每一句中文都有英文翻譯', async () => {
  const learning = await read('../src/components/HrWorkerLearning.jsx');
  assert.match(learning, /import HrToneQuiz from '@\/components\/HrToneQuiz';/);
  assert.match(learning, /<HrToneQuiz key=\{`tone-\$\{unit\.id\}`\} vocabulary=\{unit\.vocabulary\} \/>/);
  const quiz = await read('../src/components/HrToneQuiz.jsx');
  const quoted = [...quiz.matchAll(/(?:'|>)([^'<>{}`]*[一-鿿][^'<>{}`]*)(?:'|<)/g)].map(match => match[1].trim());
  assert.ok(quoted.length >= 15);
  for (const text of quoted) assert.ok(TRAINING_CENTER_EN[text] || translateTrainingCenterPattern(text), `missing English translation: ${text}`);
});

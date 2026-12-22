import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('字卡以詞為主鍵：id 不帶 level 前綴，同一詞跨 level 同一進度', () => {
  const lib = read('../src/lib/mandarin-tutor.js');
  assert.match(lib, /id: c\.id,/);
  assert.doesNotMatch(lib, /id: `\$\{level\}-\$\{c\.id\}`/);
  assert.match(lib, /export function normalizeFlashcardId/);
  assert.match(lib, /export function getTutorCardByWord/);
  assert.match(lib, /export function getUnitTutorWords/);
  const cards = JSON.parse(read('../src/lib/mandarin-a1-cards.json')).cards;
  const ma = cards.find(c => c.zh === '媽');
  assert.equal(ma.id, 'zh-f6d5132c772a');
  assert.equal(ma.sourceUnit, 1);
});

test('進度遷移冪等合併、寫入正規化、練習標明', () => {
  const schema = read('../src/lib/hr-training-center.js');
  assert.match(schema, /DELETE FROM hr_flashcard_progress a USING hr_flashcard_progress b/);
  assert.match(schema, /UPDATE hr_flashcard_progress SET card_id=regexp_replace/);
  const route = read('../src/app/api/hr/learning/route.js');
  assert.match(route, /normalizeCardId/);
  const tutor = read('../src/components/HrMandarinTutor.jsx');
  assert.match(tutor, /練習測驗（不記錄成績）/);
  assert.match(tutor, /未報名先預習、報名後複習/);
  assert.match(tutor, /normalizeFlashcardId\(id\)/);
  const learning = read('../src/components/HrWorkerLearning.jsx');
  assert.match(learning, /getTutorCardByWord/);
  assert.match(learning, /cardStatus=\{cardStatus\}/);
  const quizReview = read('../src/lib/hr-tc-quiz-review.js');
  assert.doesNotMatch(quizReview, /\$\{level\}-\$\{id\}/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { nextFlashcardSchedule, isDue, toneOfPinyin, buildFlashcardQuiz } from '../src/lib/hr-flashcard-srs.js';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const DAY = 86400000;

test('SRS 間隔：答錯 1 天、答對 3/7/14、答錯重置', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  assert.equal(nextFlashcardSchedule(null, 'wrong', now).intervalDays, 1);
  assert.equal(nextFlashcardSchedule(null, 'review', now).status, 'review');
  let cur = nextFlashcardSchedule(null, 'correct', now);
  assert.equal(cur.intervalDays, 3);
  cur = nextFlashcardSchedule(cur, 'correct', now);
  assert.equal(cur.intervalDays, 7);
  cur = nextFlashcardSchedule(cur, 'correct', now);
  assert.equal(cur.intervalDays, 14);
  assert.equal(cur.status, 'known');
  assert.equal(nextFlashcardSchedule(cur, 'wrong', now).intervalDays, 1);
  assert.equal(new Date(nextFlashcardSchedule(null, 'wrong', now).nextReviewAt) - now, DAY);
  assert.equal(isDue({ nextReviewAt: '2026-12-19T00:00:00Z' }, now), true);
  assert.equal(isDue({ nextReviewAt: '2026-12-21T00:00:00Z' }, now), false);
});

test('拼音聲調辨識', () => {
  assert.equal(toneOfPinyin('mā'), 1);
  assert.equal(toneOfPinyin('má'), 2);
  assert.equal(toneOfPinyin('mǎ'), 3);
  assert.equal(toneOfPinyin('mà'), 4);
  assert.equal(toneOfPinyin('ma'), 5);
});

test('小測驗混合題型：意思/聽力/聲調/填空', () => {
  const words = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, zh: `詞${i}`, pinyin: 'mā', en: `word${i}`, sentence: { zh: `這是詞${i}。` } }));
  const qs = buildFlashcardQuiz(words, { count: 8, random: () => 0.5 });
  assert.equal(qs.length, 8);
  const types = new Set(qs.map(q => q.type));
  assert.ok(types.has('listening') && types.has('tone'), [...types].join(','));
  for (const q of qs) assert.ok(q.options.includes(q.answer), q.type);
});

test('字卡進度存 DB 與到期推播接線', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_flashcard_progress/);
  const route = await read('../src/app/api/hr/learning/route.js');
  assert.match(route, /flashcard-import/);
  assert.match(route, /dueCount/);
  const tutor = await read('../src/components/HrMandarinTutor.jsx');
  assert.match(tutor, /flashcards=1/);
  assert.match(tutor, /isDue\(schedules\[w\.id\]\)/);
  const reminders = await read('../src/lib/hr-schedule-reminders-store.js');
  assert.match(reminders, /flashcard-review/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unitLearningSteps } from '../src/lib/hr-learning.js';
import { nextUpcomingTrainingEvent, reviewCardCount } from '../src/lib/hr-worker-training.js';
import { TRAINING_CENTER_EN } from '../src/lib/hr-translations-training.js';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('單元分段：依內容決定步驟，沒內容的段落跳過', () => {
  assert.deepEqual(unitLearningSteps({ hasVocabulary: true, hasExamples: true, hasDialogue: true, hasQuiz: true }), ['vocabulary', 'examples', 'dialogue', 'quiz']);
  assert.deepEqual(unitLearningSteps({ hasVocabulary: true, hasQuiz: true }), ['vocabulary', 'quiz']);
  assert.deepEqual(unitLearningSteps({}), []);
});

test('今日任務：最近的重要日期與待複習字卡數', () => {
  const today = new Date(2026, 11, 20);
  const courses = [
    { course_name: '中文 A1', class_name: 'A班', training_start_date: '2026-12-01', exam_date: '2027-01-05', certificate_issue_date: '2027-01-20' },
    { course_name: '中文 A1', class_name: 'B班', training_end_date: '2026-12-28' },
  ];
  const next = nextUpcomingTrainingEvent(courses, today);
  assert.deepEqual([next.key, next.date, next.days], ['end', '2026-12-28', 8]);
  assert.equal(nextUpcomingTrainingEvent([{ exam_date: '2026-01-01' }], today), null);
  assert.equal(reviewCardCount({ marks: { a: 'review', b: 'known', c: 'review' } }), 2);
  assert.equal(reviewCardCount(null), 0);
  assert.equal(reviewCardCount({}), 0);
});

test('畫面：今日任務卡、單元分段、小測驗通過自動完成', async () => {
  const training = await read('../src/components/HrWorkerTraining.jsx');
  assert.match(training, /今日任務/);
  assert.match(training, /reviewCardCount/);
  assert.match(training, /nextUpcomingTrainingEvent/);
  assert.match(training, /initialUnitId=\{initialUnitId\}/);
  const learning = await read('../src/components/HrWorkerLearning.jsx');
  assert.match(learning, /unitLearningSteps/);
  assert.match(learning, /currentStep === 'vocabulary'/);
  assert.match(learning, /currentStep === 'quiz'/);
  assert.match(learning, /result\.passed && !completed\.includes/);
  assert.match(learning, /小測驗通過，這個單元已自動標記完成。/);
  assert.ok(TRAINING_CENTER_EN['小測驗通過，這個單元已自動標記完成。']);
});

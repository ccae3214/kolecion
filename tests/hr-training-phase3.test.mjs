import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { learningStreak, earnedBadges, isLagging } from '../src/lib/hr-learning-streak.js';
import { buildStudentProgress } from '../src/lib/hr-tc-student-progress.js';
const read = p => readFile(new URL(p, import.meta.url), 'utf8');

test('連續天數：今天沒學不算斷、斷一天歸零', () => {
  assert.equal(learningStreak(['2026-12-18','2026-12-19','2026-12-20'], '2026-12-20'), 3);
  assert.equal(learningStreak(['2026-12-18','2026-12-19'], '2026-12-20'), 2);
  assert.equal(learningStreak(['2026-12-18'], '2026-12-20'), 0);
});
test('徽章依門檻發放', () => {
  const ids = earnedBadges({ streak: 7, completedUnits: 23, totalUnits: 23, knownCards: 120 }).map(b => b.id);
  assert.deepEqual(ids, ['first-unit','streak-3','streak-7','known-100','all-units']);
});
test('落後判斷：7 天沒學習或從未學習', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  assert.equal(isLagging({ total: 23, done: 1, lastActivity: '2026-12-10T00:00:00Z' }, now), true);
  assert.equal(isLagging({ total: 23, done: 1, lastActivity: '2026-12-19T00:00:00Z' }, now), false);
  assert.equal(isLagging({ total: 23, done: 23, lastActivity: null }, now), false);
});
test('學員一覽含字卡、連續天數與落後旗標', () => {
  const [group] = buildStudentProgress({
    classes: [{ id: 1, course_id: 9 }], enrollments: [{ id: 1, class_id: 1, worker_id: 5, worker_name: 'Maria' }],
    units: [{ id: 1, course_id: 9 }, { id: 2, course_id: 9 }],
    progress: [{ worker_id: 5, unit_id: 1, completed_at: '2026-12-19T00:00:00Z' }], quizzes: [],
    flashcards: [{ worker_id: 5, known: 42, due: 3, last_at: '2026-12-19T00:00:00Z' }],
    activity: [{ worker_id: 5, d: '2026-12-19' }, { worker_id: 5, d: '2026-12-18' }],
    now: new Date('2026-12-20T00:00:00Z'),
  });
  const st = group.students[0];
  assert.equal(st.flashcards.known, 42); assert.equal(st.flashcards.due, 3);
  assert.equal(st.lagging, false);
});
test('活動表與權限範圍接線', async () => {
  assert.match(await read('../src/lib/hr-training-center.js'), /hr_learning_activity/);
  assert.match(await read('../src/app/api/hr/training-center/route.js'), /hr_flashcard_progress f/);
  assert.match(await read('../src/components/HrWorkerTraining.jsx'), /streak=1/);
});

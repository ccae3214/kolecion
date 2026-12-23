import assert from 'node:assert/strict';
import test from 'node:test';
import { isLagging, lastLearningActivitySql, LAGGING_DAYS } from '../src/lib/hr-learning-activity.js';
import { isLagging as streakIsLagging } from '../src/lib/hr-learning-streak.js';

// 第一性審查第 11 項：學習落後單一事實來源。
test('門檻與判定：7 天、完成不算、從未學習算', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  assert.equal(LAGGING_DAYS, 7);
  assert.equal(isLagging({ total: 10, done: 1, lastActivity: '2026-12-17T00:00:00Z' }, now), true);
  assert.equal(isLagging({ total: 10, done: 1, lastActivity: '2026-12-18T00:00:00Z' }, now), false);
  assert.equal(isLagging({ total: 10, done: 10, lastActivity: null }, now), false);
  assert.equal(isLagging({ total: 10, done: 0, lastActivity: null }, now), true);
  assert.equal(streakIsLagging, isLagging);
});

test('活動 SQL 含四個來源，課程限定只套單元與測驗', () => {
  const global = lastLearningActivitySql('$1');
  for (const table of ['hr_tc_unit_progress', 'hr_tc_quiz_results', 'hr_flashcard_progress', 'hr_learning_activity']) {
    assert.ok(global.includes(table), table);
  }
  assert.ok(global.includes('MAX(p.completed_at)'), '單元完成時間用 completed_at');
  assert.ok(!global.includes('course_id'));
  const scoped = lastLearningActivitySql('e.worker_id', 'cl.course_id');
  assert.equal(scoped.match(/u\.course_id=cl\.course_id/g).length, 2);
});

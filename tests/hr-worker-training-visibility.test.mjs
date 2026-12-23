import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  loadWorkerTrainingCourses,
  WORKER_TRAINING_COURSES_SQL,
  WORKER_TRAINING_COURSES_CORE_SQL,
  WORKER_TRAINING_COURSES_MINIMAL_SQL,
} from '../src/lib/hr-worker-training-courses.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const quiet = { error: () => {} };
const missingColumn = column => Object.assign(new Error(`column ${column} does not exist`), { code: '42703' });

test('學員課程：完整查詢成功就直接回傳，不降級', async () => {
  const calls = [];
  const result = await loadWorkerTrainingCourses(async (sql, params) => {
    calls.push([sql, params]);
    return [{ id: 1, course_id: 9, payment_status: 'paid' }];
  }, 42, { log: quiet });
  assert.equal(result.tier, 'full');
  assert.equal(result.errorCode, null);
  assert.equal(result.courses.length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], [42]);
});

test('學員課程：新欄位缺失（payment_reported_at 等）只降級，課程不整段消失', async () => {
  const result = await loadWorkerTrainingCourses(async sql => {
    if (sql === WORKER_TRAINING_COURSES_SQL) throw missingColumn('e.payment_reported_at');
    return [{ id: 1, course_id: 9, payment_status: 'paid' }];
  }, 42, { log: quiet });
  assert.equal(result.tier, 'core');
  assert.equal(result.courses[0].payment_status, 'paid', '核心降級仍帶收費狀態，進入學習 gate 不受影響');
  assert.equal(result.errorCode, null);
});

test('學員課程：核心查詢也失敗時退到最小查詢，至少看得到報名的課程', async () => {
  const result = await loadWorkerTrainingCourses(async sql => {
    if (sql !== WORKER_TRAINING_COURSES_MINIMAL_SQL) throw missingColumn('e.payment_status');
    return [{ id: 1, course_id: 9, payment_status: 'unpaid' }];
  }, 42, { log: quiet });
  assert.equal(result.tier, 'minimal');
  assert.equal(result.courses.length, 1);
});

test('學員課程：三層全失敗才回空，並帶 errorCode 讓畫面顯示讀取失敗', async () => {
  const result = await loadWorkerTrainingCourses(async () => { throw missingColumn('x'); }, 42, { log: quiet });
  assert.deepEqual(result.courses, []);
  assert.equal(result.tier, null);
  assert.equal(result.errorCode, '42703');
});

test('學員課程：ensureSchema 失敗不中止讀取（表已存在時照常查）', async () => {
  const result = await loadWorkerTrainingCourses(
    async () => [{ id: 1, course_id: 9, payment_status: 'partial' }],
    42,
    { ensureSchema: async () => { throw new Error('migration step failed'); }, log: quiet },
  );
  assert.equal(result.tier, 'full');
  assert.equal(result.courses.length, 1);
});

test('學員課程 SQL：中心名稱 LEFT JOIN，中心帳號不存在課程也不消失', () => {
  for (const sql of [WORKER_TRAINING_COURSES_SQL, WORKER_TRAINING_COURSES_CORE_SQL, WORKER_TRAINING_COURSES_MINIMAL_SQL]) {
    assert.match(sql, /LEFT JOIN hr_members ctr ON ctr\.id=cl\.center_id/);
    assert.doesNotMatch(sql, /(?<!LEFT )JOIN hr_members ctr/);
  }
  assert.match(WORKER_TRAINING_COURSES_SQL, /LEFT JOIN hr_training_centers tc ON tc\.id=cl\.center_id/);
  assert.match(WORKER_TRAINING_COURSES_SQL, /COALESCE\(tc\.payment_instructions,''\) AS payment_instructions/);
  // 降級層不碰新表／新欄位
  assert.doesNotMatch(WORKER_TRAINING_COURSES_CORE_SQL, /hr_training_centers|e\.payment_reported|hr_tc_batches|certification_records/);
  assert.doesNotMatch(WORKER_TRAINING_COURSES_MINIMAL_SQL, /e\.payment_status|hr_tc_certifications/);
});

test('接線：/api/hr 用分層降級並回傳 trainingCoursesError，Portal 傳給訓練頁', async () => {
  const route = await read('../src/app/api/hr/route.js');
  assert.match(route, /loadWorkerTrainingCourses\(query, principal\.worker_id/);
  assert.match(route, /trainingCourses, trainingCoursesError, trainingEnrollments/);
  assert.doesNotMatch(route, /hr_worker_training_read_failed.*trainingCourses = \[\]/, '不再失敗就整段回 []');
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /loadError=\{data\.trainingCoursesError\|\|null\}/);
});

test('學習 API：readableCourse 中心名稱 LEFT JOIN；pace 失敗退回不讀出席版本', async () => {
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.doesNotMatch(learning, /(?<!LEFT )JOIN hr_members ctr/);
  assert.match(learning, /paceSql\(false\)/, 'pace 降級查詢');
  assert.match(learning, /hr_learning_pace_degraded/);
  const requests = await read('../src/app/api/hr/training-requests/route.js');
  assert.doesNotMatch(requests, /(?<!LEFT )JOIN hr_members ctr/, '可報名班別不因中心帳號不存在消失');
});

test('學員訓練頁：pace 未載入／失敗仍顯示課程與入口；讀取失敗不顯示未報名', async () => {
  const ui = await read('../src/components/HrWorkerTraining.jsx');
  assert.doesNotMatch(ui, /\{paceByEnrollment && courses\.map/, '今日任務不再被 pace gate 整段擋住');
  assert.doesNotMatch(ui, /if \(!paceRow\) return null/, '單筆 pace 缺失不讓該課程消失');
  assert.match(ui, /paceByEnrollment\?\.\[Number\(course\.id\)\]/);
  assert.match(ui, /setPaceFailed\(true\)/);
  assert.match(ui, /loadError && <p role="alert">/, '錯誤可見');
  assert.match(ui, /courses\.length === 0 && !loadError/, '讀取失敗不宣稱未報名');
  // 今日任務：paid 進入學習、partial 預覽、未繳顯示繳費提示
  assert.match(ui, /partial && course\.course_id && <p><button[^>]*>.*預覽單元/s);
  assert.match(ui, /course\.payment_status === 'paid' && <p><button/, '課程清單 paid 入口維持');
});

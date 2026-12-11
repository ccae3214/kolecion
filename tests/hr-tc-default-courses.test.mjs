import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_COURSES, importDefaultCourse } from '../src/lib/hr-tc-default-courses.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// 解析 seed SQL 每個單元的 VALUES（與 hr-mandarin-a1-course-seed.test.mjs 相同做法），確認網站匯入的資料和 SQL 完全一致。
function parseUnits(sql) {
  return sql.split('\n').filter(line => /^\s+\(\d+, E'/.test(line)).map(line => {
    const tokens = [...line.matchAll(/E'((?:[^']|'')*)'|(\d+)/g)].map(match => match[2] !== undefined ? Number(match[2]) : match[1].replace(/''/g, "'").replace(/\\n/g, '\n'));
    const [position, name, name_en, hours, topics, topics_en, examples, vocabulary, dialogue, category, category_en] = tokens;
    return { position, name, name_en, hours, topics, topics_en, examples, vocabulary, dialogue, category, category_en };
  });
}

test('預設課程「中文 A1」：23 個單元、252 小時，內容與 seed SQL 完全相同', async () => {
  const course = DEFAULT_COURSES['mandarin-a1'];
  assert.equal(course.units.length, 23);
  assert.equal(course.hours, 252);
  assert.equal(course.name, 'Mandarin A1 Course (Kolecion)');
  assert.deepEqual(course.units, parseUnits(await read('../scripts/seed-mandarin-a1-course.sql')));
});

// 假的資料庫：記下每個查詢，依內容回傳資料。
function fakePool({ existingCourse = null, existingUnits = [] } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/FROM hr_tc_courses WHERE center_id/.test(sql)) return { rows: existingCourse ? [{ id: existingCourse }] : [], rowCount: existingCourse ? 1 : 0 };
      if (/FROM hr_tc_certifications WHERE/.test(sql)) return { rows: [{ id: 5 }], rowCount: 1 };
      if (/INSERT INTO hr_tc_courses/.test(sql)) return { rows: [{ id: 9 }], rowCount: 1 };
      if (/INSERT INTO hr_tc_course_units/.test(sql)) return { rows: [], rowCount: existingUnits.includes(params[3]) ? 0 : 1 };
      return { rows: [], rowCount: 0 };
    },
    release() { released = true; },
  };
  return { pool: { connect: async () => client }, calls, isReleased: () => released };
}

test('匯入：新訓練中心會建立證照、課程與全部單元，並在同一個交易內完成', async () => {
  const { pool, calls, isReleased } = fakePool();
  const result = await importDefaultCourse(pool, 7, 'mandarin-a1');
  assert.deepEqual(result, { courseId: 9, created: true, added: 23, total: 23 });
  assert.equal(calls[0].sql, 'BEGIN');
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.ok(calls.some(call => /INSERT INTO hr_tc_certifications/.test(call.sql) && call.params[1] === '中文A1'));
  assert.ok(isReleased());
});

test('匯入：課程已存在就沿用（證照改過名也一樣），只補缺的單元', async () => {
  const names = DEFAULT_COURSES['mandarin-a1'].units.slice(0, 20).map(unit => unit.name);
  const { pool, calls } = fakePool({ existingCourse: 41, existingUnits: names });
  const result = await importDefaultCourse(pool, 7, 'mandarin-a1');
  assert.deepEqual(result, { courseId: 41, created: false, added: 3, total: 23 });
  assert.ok(!calls.some(call => /INSERT INTO hr_tc_certifications|INSERT INTO hr_tc_courses/.test(call.sql)));
  assert.ok(calls.some(call => /UPDATE hr_tc_courses SET hours/.test(call.sql)));
});

test('匯入失敗會回復交易並釋放連線；未知的課程代碼會被拒絕', async () => {
  const { pool, calls, isReleased } = fakePool();
  const original = pool.connect;
  pool.connect = async () => { const client = await original(); const run = client.query.bind(client); client.query = async (sql, params) => { if (/INSERT INTO hr_tc_course_units/.test(sql)) throw new Error('boom'); return run(sql, params); }; return client; };
  await assert.rejects(() => importDefaultCourse(pool, 7, 'mandarin-a1'), /boom/);
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
  assert.ok(isReleased());
  await assert.rejects(() => importDefaultCourse(pool, 7, 'nope'), /unknown_default_course/);
});

test('接線：API 動作與訓練中心課程頁按鈕都已接上', async () => {
  assert.match(await read('../src/app/api/hr/training-center/route.js'), /resource === 'import-course'[\s\S]*importDefaultCourse\(pool, center\.id, body\.courseKey\)/);
  assert.match(await read('../src/components/HrTrainingCenterWorkspace.jsx'), /importDefaultCourse\('mandarin-a1'\)/);
});

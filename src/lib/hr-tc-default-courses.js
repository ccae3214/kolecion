// 訓練中心的「預設課程」：一鍵把整門課程（證照、課程、所有單元的學習內容）放到某個訓練中心底下。
// 內容來源是 src/data/mandarin-a1-course.js（由 scripts/build-mandarin-a1-course.mjs 產生）；
// 行為和 scripts/seed-mandarin-a1-course.sql 相同，但不需要登入伺服器執行 SQL。
// 可重複執行：已存在的證照、課程、單元（名稱相同）不會被覆蓋，在網站上編輯過的內容不會被蓋掉；缺的單元會補上。
import mandarinA1Units from '../data/mandarin-a1-course.js';

export const DEFAULT_COURSES = {
  'mandarin-a1': {
    certification: '中文A1',
    name: 'Mandarin A1 Course (Kolecion)',
    label: '中文 A1',
    hours: mandarinA1Units.reduce((sum, unit) => sum + unit.hours, 0),
    units: mandarinA1Units,
  },
};

export const DEFAULT_COURSE_KEYS = Object.keys(DEFAULT_COURSES);

// pool：pg Pool（要 connect() 開交易）。回傳 { courseId, created, added, total }。
export async function importDefaultCourse(pool, centerId, key) {
  const def = DEFAULT_COURSES[key];
  if (!def) throw new Error('unknown_default_course');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 同名課程已經存在（即使證照後來改過名）就直接用，不再另外建一份。
    let course = (await client.query('SELECT id FROM hr_tc_courses WHERE center_id=$1 AND name=$2 ORDER BY id LIMIT 1', [centerId, def.name])).rows[0];
    const created = !course;
    if (!course) {
      await client.query('INSERT INTO hr_tc_certifications(center_id,name) VALUES($1,$2) ON CONFLICT(center_id,name) DO NOTHING', [centerId, def.certification]);
      const certification = (await client.query('SELECT id FROM hr_tc_certifications WHERE center_id=$1 AND name=$2', [centerId, def.certification])).rows[0];
      course = (await client.query('INSERT INTO hr_tc_courses(center_id,certification_id,name,hours) VALUES($1,$2,$3,$4) RETURNING id', [centerId, certification.id, def.name, def.hours])).rows[0];
    } else {
      // 時數原本沒填才補。
      await client.query('UPDATE hr_tc_courses SET hours=$2,updated_at=NOW() WHERE id=$1 AND hours IS NULL', [course.id, def.hours]);
    }
    let added = 0;
    for (const unit of def.units) {
      const inserted = await client.query(`INSERT INTO hr_tc_course_units(center_id,course_id,position,name,name_en,hours,topics,topics_en,examples,vocabulary,dialogue,category,category_en)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(course_id,name) DO NOTHING RETURNING id`,
      [centerId, course.id, unit.position, unit.name, unit.name_en, unit.hours, unit.topics, unit.topics_en, unit.examples, unit.vocabulary, unit.dialogue, unit.category, unit.category_en]);
      added += inserted.rowCount;
    }
    await client.query('COMMIT');
    return { courseId: Number(course.id), created, added, total: def.units.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

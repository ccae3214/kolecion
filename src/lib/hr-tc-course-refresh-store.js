// 已匯入 DB 的中文 A1 預設課程：例句/對話生活化後，把仍是舊版內容的單元更新成新版（一次性）。
// importDefaultCourse 是 ON CONFLICT DO NOTHING（不覆蓋既有單元），所以需要這一步；
// 只更新 examples/dialogue 仍等於舊版的列，訓練中心手動編輯過的內容不覆蓋。
//
// 水位（hr_migration_watermarks）：這是一次性更新，跑完就記錄版本，之後每次啟動只查水位、
// 不再跑 23 條 UPDATE。判斷依據：
// - 匯入來源 src/data/mandarin-a1-course.js 已是新版內容（23 個單元與 newExamples/newDialogue
//   逐一相同），之後才匯入的中心直接拿到新版，不需要再 refresh；refresh 只救 2026-12-20
//   之前匯入、內容還停在舊版的列。
// - UPDATE 本身有「仍等於舊版才更新」的守衛，部署後第一次啟動重跑一次也無害（已更新的列
//   不符合守衛、不會被改）；跑完寫水位，之後跳過。
// - 未來若再有同類一次性內容更新：換 REFRESH_VERSION（或新 key）即可再跑一次，不必刪水位表。
// 更新與寫水位在同一個 transaction：中途失敗整批 rollback、不寫水位，下次啟動再試。
import { COURSE_CONTENT_REFRESH } from './hr-tc-course-content-refresh.js';
import { CREATE_WATERMARKS_SQL, CREATE_MIGRATION_HISTORY_SQL } from './hr-migration-watermark.js';

export { CREATE_WATERMARKS_SQL };

export const DEFAULT_COURSE_NAME = 'Mandarin A1 Course (Kolecion)';
export const COURSE_REFRESH_WATERMARK_KEY = 'tc-course-content-refresh';
export const COURSE_REFRESH_VERSION = '2026-12-20-livelier-sentences-v1';

export async function refreshDefaultCourseContent(pool) {
  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  try {
    await client.query('BEGIN');
    await client.query(CREATE_WATERMARKS_SQL);
    await client.query(CREATE_MIGRATION_HISTORY_SQL);
    const done = (await client.query(
      'SELECT version FROM hr_migration_watermarks WHERE key=$1', [COURSE_REFRESH_WATERMARK_KEY])).rows?.[0];
    if (done?.version === COURSE_REFRESH_VERSION) {
      await client.query('COMMIT');
      return 0;
    }
    let updated = 0;
    for (const unit of COURSE_CONTENT_REFRESH) {
      const result = await client.query(
        `UPDATE hr_tc_course_units u
            SET examples = $3, dialogue = $5, updated_at = NOW()
           FROM hr_tc_courses c
          WHERE u.course_id = c.id AND c.name = $1 AND u.name = $2
            AND u.examples = $4 AND u.dialogue = $6`,
        [DEFAULT_COURSE_NAME, unit.name, unit.newExamples, unit.oldExamples, unit.newDialogue, unit.oldDialogue],
      );
      updated += result.rowCount || 0;
    }
    await client.query(
      `INSERT INTO hr_migration_watermarks(key, version, detail) VALUES($1,$2,$3)
       ON CONFLICT(key) DO UPDATE SET version=EXCLUDED.version, detail=EXCLUDED.detail, applied_at=NOW()`,
      [COURSE_REFRESH_WATERMARK_KEY, COURSE_REFRESH_VERSION, `updated_units=${updated}`],
    );
    await client.query(
      `INSERT INTO hr_migration_history(key,version,status,detail) VALUES($1,$2,'applied',$3)`,
      [COURSE_REFRESH_WATERMARK_KEY, COURSE_REFRESH_VERSION, `updated_units=${updated}`],
    );
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release?.();
  }
}

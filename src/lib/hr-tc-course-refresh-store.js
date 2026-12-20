// 已匯入 DB 的中文 A1 預設課程：例句/對話生活化後，啟動時把仍是舊版內容的單元更新成新版。
// importDefaultCourse 是 ON CONFLICT DO NOTHING（不覆蓋既有單元），所以需要這一步；
// 只更新 examples/dialogue 仍等於舊版的列，訓練中心手動編輯過的內容不覆蓋。
import { COURSE_CONTENT_REFRESH } from './hr-tc-course-content-refresh.js';

export const DEFAULT_COURSE_NAME = 'Mandarin A1 Course (Kolecion)';

export async function refreshDefaultCourseContent(pool) {
  let updated = 0;
  for (const unit of COURSE_CONTENT_REFRESH) {
    const result = await pool.query(
      `UPDATE hr_tc_course_units u
          SET examples = $3, dialogue = $5, updated_at = NOW()
         FROM hr_tc_courses c
        WHERE u.course_id = c.id AND c.name = $1 AND u.name = $2
          AND u.examples = $4 AND u.dialogue = $6`,
      [DEFAULT_COURSE_NAME, unit.name, unit.newExamples, unit.oldExamples, unit.newDialogue, unit.oldDialogue],
    );
    updated += result.rowCount || 0;
  }
  return updated;
}

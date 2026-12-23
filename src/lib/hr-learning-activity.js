// 「學習落後」單一事實來源（第一性審查第 11 項）。
// 過去三份定義：工作者首頁內嵌 SQL（活動少算 hr_learning_activity）、
// 訓練中心進度 isLagging、自動催提醒第三份 SQL。活動來源與門檻只定義在這裡：
// 單元完成、測驗、字卡複習、開啟單元／看影片（hr_learning_activity）都算學習活動。

export const LAGGING_DAYS = 7;
const DAY_MS = 86400000;

// 距上次學習活動是否已達落後門檻。課程已完成（done >= total）不算落後；
// 從未學習（lastActivity 為空）視為落後，呼叫端自行決定開班天數門檻。
export function isLagging({ total, done, lastActivity }, now = new Date()) {
  if (!total || done >= total) return false;
  if (!lastActivity) return true;
  return now - new Date(lastActivity) >= LAGGING_DAYS * DAY_MS;
}

// 最近學習活動時間的 SQL 片段（純字串組裝，不碰資料庫）。
// workerExpr：工作者 id 的 SQL 表達式（如 '$1'、'e.worker_id'）。
// courseExpr：選填，限定單元／測驗只算該課程（如 'cl.course_id'）；
// 字卡與學習活動沒有課程欄位，維持全域，與既有催提醒口徑一致。
export function lastLearningActivitySql(workerExpr, courseExpr = null) {
  const unitJoin = courseExpr ? ' JOIN hr_tc_course_units u ON u.id=p.unit_id' : '';
  const unitWhere = courseExpr ? ` AND u.course_id=${courseExpr}` : '';
  const quizJoin = courseExpr ? ' JOIN hr_tc_course_units u ON u.id=q.unit_id' : '';
  const quizWhere = courseExpr ? ` AND u.course_id=${courseExpr}` : '';
  return `(SELECT MAX(x.at) FROM (
          SELECT MAX(p.completed_at) AS at FROM hr_tc_unit_progress p${unitJoin}
            WHERE p.worker_id=${workerExpr}${unitWhere}
          UNION ALL SELECT MAX(q.created_at) FROM hr_tc_quiz_results q${quizJoin}
            WHERE q.worker_id=${workerExpr}${quizWhere}
          UNION ALL SELECT MAX(f.updated_at) FROM hr_flashcard_progress f WHERE f.worker_id=${workerExpr}
          UNION ALL SELECT MAX(a.updated_at) FROM hr_learning_activity a WHERE a.worker_id=${workerExpr}
        ) AS x)`;
}

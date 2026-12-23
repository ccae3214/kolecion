// 學員端「我報名的訓練課程」讀取（/api/hr 的 trainingCourses）。
//
// 為什麼要分層降級：這支查詢以前把所有欄位綁在同一條 SQL 裡，try/catch 失敗就回 []。
// 只要任一新欄位／新表在正式 DB 還沒建好（migration 逐步隔離後，單一步驟失敗
// 不再擋啟動、但欄位就是不存在），例如 e.payment_reported_at、
// hr_training_centers.payment_instructions、hr_tc_certification_records.source、
// hr_tc_batches.has_roster，全部學員的課程就整段消失，畫面還顯示「尚未報名」，
// 完全看不出是讀取失敗。現在：
//   1) ensureSchema 失敗不中止讀取（表多半已存在，繼續查；失敗只記錄）。
//   2) 完整查詢失敗 → 核心查詢（只用早期就有的表／欄位）→ 最小查詢
//      （報名＋班別＋課程，連 payment_status 都不讀）逐層降級，
//      課程至少看得到、進得去，缺的只是批次／取證／繳費回報等附屬資訊。
//   3) 三層全失敗才回空，並帶 errorCode 讓畫面顯示「讀取失敗」而不是「未報名」。
//
// 中心名稱一律 LEFT JOIN：center_id 的 FK 已改指向 hr_training_centers
// （hr-training-center-entity），中心帳號（hr_members）被刪或還沒建時
// 資料仍保留；以前 INNER JOIN hr_members ctr 會讓該中心所有學員的課程
// 整列消失。名稱優先用中心資料列的 name，沒有才退回帳號 display_name。

const CENTER_NAME_SQL = "COALESCE(NULLIF(tc.name,''), ctr.display_name, '') AS center_name";

// 完整查詢：含證照批次、個人取證紀錄、繳費回報與中心繳費方式。
export const WORKER_TRAINING_COURSES_SQL = `SELECT e.id, co.id AS course_id, cl.name AS class_name, c.name AS certification_name, co.name AS course_name, NULLIF((SELECT COALESCE(SUM(u.hours),0) FROM hr_tc_course_units u WHERE u.course_id=co.id),0)::int AS hours, ${CENTER_NAME_SQL},
    to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date, to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
    to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date, cl.exam_location, COALESCE(to_char(rec.issued_date,'YYYY-MM-DD'), to_char(cl.certificate_issue_date,'YYYY-MM-DD')) AS certificate_issue_date, CASE WHEN rec.issued_date IS NOT NULL THEN 'personal_records' WHEN cl.certificate_issue_date IS NOT NULL THEN 'planned' ELSE '' END AS certificate_issue_source, rec.status AS certification_record_status, rec.source AS certification_record_source, rec.certificate_no AS certification_certificate_no,
    to_char(b.applied_date,'YYYY-MM-DD') AS batch_applied_date, CASE rec.status WHEN 'obtained' THEN 'issued' WHEN 'assessment' THEN 'submitted' WHEN 'pending' THEN 'preparing' WHEN 'failed' THEN NULL WHEN 'revoked' THEN NULL ELSE b.status END AS batch_status, e.payment_status, e.amount_paid, e.payment_reported_at, e.payment_reported_amount, co.fee AS course_fee, co.currency AS course_currency,
    COALESCE(tc.payment_instructions,'') AS payment_instructions
  FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_certifications c ON c.id=cl.certification_id
  JOIN hr_tc_courses co ON co.id=cl.course_id
  LEFT JOIN hr_members ctr ON ctr.id=cl.center_id
  LEFT JOIN hr_training_centers tc ON tc.id=cl.center_id
  LEFT JOIN LATERAL (SELECT applied_date,
    -- 批次綁名單：不在名單內（或標記未過）的學員不顯示該批次狀態；舊批次無名單視為全班。
    CASE WHEN has_roster AND NOT EXISTS(SELECT 1 FROM hr_tc_batch_students bs WHERE bs.batch_id=hr_tc_batches.id AND bs.worker_id=e.worker_id AND bs.result<>'failed')
      THEN NULL ELSE status END AS status
    FROM hr_tc_batches WHERE class_id=cl.id ORDER BY applied_date DESC NULLS LAST, id DESC LIMIT 1) b ON TRUE
  LEFT JOIN LATERAL (SELECT status, source, certificate_no, issued_date FROM hr_tc_certification_records
    WHERE worker_id=e.worker_id AND class_id=cl.id
    ORDER BY (status='obtained') DESC, updated_at DESC LIMIT 1) rec ON TRUE
  WHERE e.worker_id=$1 ORDER BY cl.training_start_date, e.id`;

// 核心降級：不碰 hr_training_centers／批次／取證紀錄／繳費回報欄位，
// 只留課程本體、日期與收費狀態（進入學習的 gate 需要 payment_status）。
export const WORKER_TRAINING_COURSES_CORE_SQL = `SELECT e.id, co.id AS course_id, cl.name AS class_name, c.name AS certification_name, co.name AS course_name, NULL::int AS hours,
    COALESCE(ctr.display_name, '') AS center_name,
    to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date, to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
    to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date, cl.exam_location,
    to_char(cl.certificate_issue_date,'YYYY-MM-DD') AS certificate_issue_date,
    CASE WHEN cl.certificate_issue_date IS NOT NULL THEN 'planned' ELSE '' END AS certificate_issue_source,
    NULL AS certification_record_status, NULL AS certification_record_source, NULL AS certification_certificate_no,
    NULL AS batch_applied_date, NULL AS batch_status, e.payment_status, e.amount_paid,
    NULL AS payment_reported_at, NULL AS payment_reported_amount, NULL AS course_fee, NULL AS course_currency,
    '' AS payment_instructions
  FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
  JOIN hr_tc_certifications c ON c.id=cl.certification_id
  JOIN hr_tc_courses co ON co.id=cl.course_id
  LEFT JOIN hr_members ctr ON ctr.id=cl.center_id
  WHERE e.worker_id=$1 ORDER BY cl.training_start_date, e.id`;

// 最小降級：連 payment_status／證照表都不讀。payment_status 給 'unpaid'
// 只是畫面佔位（不誤開學習內容；學習 API 仍以 DB 實際收費狀態把關），
// 重點是學員看得到自己報名的課程，而不是被告知「尚未報名」。
export const WORKER_TRAINING_COURSES_MINIMAL_SQL = `SELECT e.id, co.id AS course_id, cl.name AS class_name, '' AS certification_name, co.name AS course_name, NULL::int AS hours,
    COALESCE(ctr.display_name, '') AS center_name,
    to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date, to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
    to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date, cl.exam_location,
    to_char(cl.certificate_issue_date,'YYYY-MM-DD') AS certificate_issue_date,
    CASE WHEN cl.certificate_issue_date IS NOT NULL THEN 'planned' ELSE '' END AS certificate_issue_source,
    NULL AS certification_record_status, NULL AS certification_record_source, NULL AS certification_certificate_no,
    NULL AS batch_applied_date, NULL AS batch_status, 'unpaid' AS payment_status, NULL AS amount_paid,
    NULL AS payment_reported_at, NULL AS payment_reported_amount, NULL AS course_fee, NULL AS course_currency,
    '' AS payment_instructions
  FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id
  JOIN hr_tc_courses co ON co.id=cl.course_id
  LEFT JOIN hr_members ctr ON ctr.id=cl.center_id
  WHERE e.worker_id=$1 ORDER BY cl.training_start_date, e.id`;

const TIERS = [
  ['full', WORKER_TRAINING_COURSES_SQL],
  ['core', WORKER_TRAINING_COURSES_CORE_SQL],
  ['minimal', WORKER_TRAINING_COURSES_MINIMAL_SQL],
];

// queryFn(sql, params) → rows；ensureSchema 可省略。
// 回傳 { courses, tier, errorCode }：tier='full'|'core'|'minimal'|null，
// 全失敗時 courses=[]、errorCode 為最後一個錯誤代碼（畫面據此顯示讀取失敗）。
export async function loadWorkerTrainingCourses(queryFn, workerId, { ensureSchema = null, log = console } = {}) {
  if (ensureSchema) {
    // schema 補齊失敗（例如某一步 migration 撞既有資料）不能讓課程整段消失：
    // 表與欄位多半早已存在，照常往下查，查不到再逐層降級。
    try { await ensureSchema(); }
    catch (error) { log.error('hr_worker_training_schema_failed', error?.code || error?.name || 'Error', error?.message || ''); }
  }
  let lastError = null;
  for (const [tier, sql] of TIERS) {
    try {
      const courses = await queryFn(sql, [workerId]);
      if (tier !== 'full') log.error('hr_worker_training_read_degraded', tier, lastError?.code || lastError?.name || 'Error', lastError?.message || '');
      return { courses, tier, errorCode: null };
    } catch (error) {
      lastError = error;
      log.error('hr_worker_training_read_failed', tier, error?.code || error?.name || 'Error', error?.message || '');
    }
  }
  return { courses: [], tier: null, errorCode: lastError?.code || lastError?.name || 'Error' };
}

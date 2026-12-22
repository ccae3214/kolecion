// Same evidence on the roster and in the background write path.
// 取證單一事實來源（第 14 項）：個人取證紀錄（hr_tc_certification_records）為準，
// 批次名單與 CAV 文件是證據來源、已同步進個人紀錄。並行期相容：還沒有個人紀錄的
// 舊證據（例如 backfill 前剛標的 issued）仍照舊推導；但已有 failed／revoked 個人紀錄
// （含更正退回）時，舊證據不得再把人推回取證——狀態退得回去。
// 批次綁學員名單（第 8 項）：issued 只推進名單內、且未被標記「未過」的學員；
// 舊批次沒有名單（has_roster=false）視為全班，維持舊行為（全班一起取證）。
// learning_evidence（第 7 項）：已報名課程的單元完成與測驗通過聚合，只做警告顯示、不擋結訓。
const batchForWorkerSql = status => `EXISTS(SELECT 1 FROM hr_tc_batches b WHERE b.class_id=cl.id AND b.status='${status}'
              AND (NOT b.has_roster OR EXISTS(SELECT 1 FROM hr_tc_batch_students bs
                WHERE bs.batch_id=b.id AND bs.worker_id=en.worker_id AND bs.result<>'failed'))
              AND NOT EXISTS(SELECT 1 FROM hr_tc_certification_records r
                WHERE r.batch_id=b.id AND r.worker_id=en.worker_id
                  AND (r.status IN ('failed','revoked') OR (r.corrected_at IS NOT NULL AND r.status<>'obtained'))))`;

const recordForClassSql = recordStatus => `EXISTS(SELECT 1 FROM hr_tc_certification_records r
              WHERE r.worker_id=en.worker_id AND r.class_id=cl.id AND r.status='${recordStatus}')`;

export const TRAINING_EVIDENCE_SQL = `COALESCE((SELECT json_agg(json_build_object(
              'class_id', cl.id,
              'start', to_char(cl.training_start_date,'YYYY-MM-DD'),
              'end', to_char(cl.training_end_date,'YYYY-MM-DD'),
              'certification_name', cert.name,
              'issued', ${recordForClassSql('obtained')} OR ${batchForWorkerSql('issued')},
              'submitted', ${recordForClassSql('assessment')} OR ${batchForWorkerSql('submitted')},
              'certification_source', (SELECT r.source FROM hr_tc_certification_records r
                WHERE r.worker_id=en.worker_id AND r.class_id=cl.id
                ORDER BY (r.status='obtained') DESC, r.updated_at DESC LIMIT 1)))
            FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
            LEFT JOIN hr_tc_certifications cert ON cert.id=cl.certification_id
            WHERE en.worker_id=w.id), '[]'::json) AS enrolled_classes,
          (EXISTS(SELECT 1 FROM hr_tc_certification_records r WHERE r.worker_id=w.id AND r.status='obtained')
            OR (EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.name='CAV／NC2 TESDA' AND d.applicable AND d.status='approved')
              AND NOT EXISTS(SELECT 1 FROM hr_tc_certification_records r
                WHERE r.worker_id=w.id AND r.source IN ('cav_document','backfill_cav')
                  AND (r.status IN ('failed','revoked') OR (r.corrected_at IS NOT NULL AND r.status<>'obtained')))))
            AS certificate_approved,
          COALESCE((SELECT json_agg(json_build_object(
              'id', r.id, 'status', r.status, 'source', r.source,
              'certification_name', r.certification_name,
              'case_certification_name', r.case_certification_name,
              'certificate_no', r.certificate_no,
              'issued_date', to_char(r.issued_date,'YYYY-MM-DD'),
              'class_id', r.class_id, 'batch_id', r.batch_id,
              'corrected', r.corrected_at IS NOT NULL))
            FROM hr_tc_certification_records r WHERE r.worker_id=w.id), '[]'::json) AS certification_records,
          (SELECT r.source FROM hr_tc_certification_records r
            WHERE r.worker_id=w.id AND r.status='obtained'
            ORDER BY r.updated_at DESC LIMIT 1) AS certification_source,
          json_build_object(
            'total_units', (SELECT COUNT(DISTINCT u.id)::int FROM hr_tc_enrollments en
              JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_tc_course_units u ON u.course_id=cl.course_id
              WHERE en.worker_id=w.id),
            'done_units', (SELECT COUNT(DISTINCT p.unit_id)::int FROM hr_tc_unit_progress p
              JOIN hr_tc_course_units u ON u.id=p.unit_id
              WHERE p.worker_id=w.id AND EXISTS(SELECT 1 FROM hr_tc_enrollments en
                JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE en.worker_id=w.id AND cl.course_id=u.course_id)),
            'quiz_taken_units', (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
              JOIN hr_tc_course_units u ON u.id=q.unit_id
              WHERE q.worker_id=w.id AND EXISTS(SELECT 1 FROM hr_tc_enrollments en
                JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE en.worker_id=w.id AND cl.course_id=u.course_id)),
            'quiz_passed_units', (SELECT COUNT(DISTINCT q.unit_id)::int FROM hr_tc_quiz_results q
              JOIN hr_tc_course_units u ON u.id=q.unit_id
              WHERE q.worker_id=w.id AND q.passed AND EXISTS(SELECT 1 FROM hr_tc_enrollments en
                JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE en.worker_id=w.id AND cl.course_id=u.course_id)),
            -- 出席證據（第 16 項＋第二輪第 11、15 項）：只算目前仍報名的班別；分母不含請假（leave）；
            -- 只計已確認紀錄（confirm_status='confirmed'）：學員自簽未確認（pending）與被駁回
            -- （rejected）不計入證據，中心確認後才計，自簽不能自己灌水。
            -- attendance_days＝點名覆蓋天數；attendance_expected＝有進行中班別（已開課未結訓，
            -- 台北日期）應該已開始點名，完全沒紀錄時 learningEvidence 列 attendance_none 警告；
            -- 已結訓舊班不預期點名，維持不警告（舊資料相容）。
            'attendance_sessions', (SELECT COUNT(*)::int FROM hr_tc_attendance a
              WHERE a.worker_id=w.id AND a.confirm_status='confirmed' AND a.status<>'leave'
                AND EXISTS(SELECT 1 FROM hr_tc_enrollments en WHERE en.worker_id=w.id AND en.class_id=a.class_id)),
            'attendance_attended', (SELECT COUNT(*)::int FROM hr_tc_attendance a
              WHERE a.worker_id=w.id AND a.confirm_status='confirmed' AND a.status IN ('present','late')
                AND EXISTS(SELECT 1 FROM hr_tc_enrollments en WHERE en.worker_id=w.id AND en.class_id=a.class_id)),
            'attendance_days', (SELECT COUNT(DISTINCT a.session_date)::int FROM hr_tc_attendance a
              WHERE a.worker_id=w.id AND a.confirm_status='confirmed'
                AND EXISTS(SELECT 1 FROM hr_tc_enrollments en WHERE en.worker_id=w.id AND en.class_id=a.class_id)),
            'attendance_expected', EXISTS(SELECT 1 FROM hr_tc_enrollments en
              JOIN hr_tc_classes cl ON cl.id=en.class_id
              WHERE en.worker_id=w.id
                AND cl.training_start_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Taipei')::date
                AND cl.training_end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Taipei')::date)
          ) AS learning_evidence`;

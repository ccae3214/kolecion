// Same evidence on the roster and in the background write path.
export const TRAINING_EVIDENCE_SQL = `COALESCE((SELECT json_agg(json_build_object('end', to_char(cl.training_end_date,'YYYY-MM-DD'),
              'issued', EXISTS(SELECT 1 FROM hr_tc_batches b WHERE b.class_id=cl.id AND b.status='issued')))
            FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id WHERE en.worker_id=w.id), '[]'::json) AS enrolled_classes,
          EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.name='CAV／NC2 TESDA' AND d.applicable AND d.status='approved') AS certificate_approved`;

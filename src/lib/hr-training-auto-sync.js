// 把自動判斷出的訓練狀態寫回資料庫，案件階段才會跟著前進。
// 取證單一事實來源（第 14 項）：批次／CAV 證據先同步進個人取證紀錄，再由紀錄推導；
// 一般狀態只往前推進（不把手動較後面的狀態改回去），但 certified 在個人紀錄已無
// obtained（批次退回、名單移除或更正撤銷）時可以退回，案件必備證照同步投影退回。
import pool from '@/lib/db';
import { refreshWorkerCases } from '@/lib/hr-case-stage';
import { deriveTrainingStatus, taipeiToday, TRAINING_STATUS_RANK } from '@/lib/hr-training-auto-status';
import { entryGateClosedSql, advanceCaseCertificationsFromTraining } from '@/lib/hr-requirements';
import { TRAINING_EVIDENCE_SQL } from '@/lib/hr-training-evidence';
import { syncBatchCertificationRecords, syncCavCertificationRecord, projectCertificationRecordsToCases } from '@/lib/hr-certification-record';

export async function syncTrainingStatuses({ db = pool, today = taipeiToday(), refresh = refreshWorkerCases } = {}) {
  // certified 者平常不掃；但個人紀錄已無 obtained（證據退回／更正撤銷）時要掃進來退狀態。
  const candidates = (await db.query(`SELECT DISTINCT en.worker_id FROM hr_tc_enrollments en
    LEFT JOIN hr_worker_health_training h ON h.worker_id=en.worker_id
    WHERE h.training_status IS DISTINCT FROM 'certified'
       OR NOT EXISTS(SELECT 1 FROM hr_tc_certification_records r
         WHERE r.worker_id=en.worker_id AND r.status='obtained')
    ORDER BY en.worker_id`)).rows;
  for (const { worker_id: workerId } of candidates) {
    const client = await db.connect();
    const run = async (sql, params) => (await client.query(sql, params)).rows;
    try {
      await client.query('BEGIN');
      const [worker] = await run('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE', [workerId]);
      if (!worker) { await client.query('ROLLBACK'); continue; }
      let [evidence] = await run(`SELECT ${TRAINING_EVIDENCE_SQL} FROM hr_workers w
        WHERE w.id=$1 AND EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.entry_gate AND d.applicable)
          AND NOT ${entryGateClosedSql('w.id')}`, [workerId]);
      if (!evidence?.enrolled_classes?.length) { await client.query('ROLLBACK'); continue; }
      // 證據 → 個人紀錄（並行期補同步；更正過的紀錄不被覆寫），再重讀推導證據。
      const batchRows = await run(`SELECT DISTINCT b.id FROM hr_tc_batches b
        JOIN hr_tc_enrollments en ON en.class_id=b.class_id
        WHERE en.worker_id=$1 AND b.status IN ('submitted','issued')`, [workerId]);
      for (const batch of batchRows) await syncBatchCertificationRecords(run, batch.id);
      const [cav] = await run(`SELECT EXISTS(SELECT 1 FROM hr_worker_documents d
        WHERE d.worker_id=$1 AND d.name='CAV／NC2 TESDA' AND d.applicable AND d.status='approved') AS approved`, [workerId]);
      if (cav?.approved) await syncCavCertificationRecord(run, workerId, true);
      if (batchRows.length || cav?.approved) {
        [evidence] = await run(`SELECT ${TRAINING_EVIDENCE_SQL} FROM hr_workers w WHERE w.id=$1`, [workerId]);
      }
      await client.query('INSERT INTO hr_worker_health_training(worker_id) VALUES($1) ON CONFLICT(worker_id) DO NOTHING', [workerId]);
      const [current] = await run('SELECT training_status FROM hr_worker_health_training WHERE worker_id=$1 FOR UPDATE', [workerId]);
      // 結訓證據（單元完成率＋測驗通過）只做警告標示，不擋結訓／取證推進（第 7 項）。
      const { status, evidenceWarning, evidenceReasons } = deriveTrainingStatus({ manualStatus: current?.training_status,
        classes: evidence.enrolled_classes, certificateApproved: evidence.certificate_approved, today,
        evidence: evidence.learning_evidence || null });
      const currentRank = TRAINING_STATUS_RANK[current?.training_status] ?? 0;
      const retreat = current?.training_status === 'certified' && status !== 'certified'
        && !(evidence.certification_records || []).some(record => record.status === 'obtained');
      if (currentRank >= TRAINING_STATUS_RANK[status] && !retreat) { await client.query('ROLLBACK'); continue; }
      await client.query("UPDATE hr_worker_health_training SET training_status=$2,updated_by='system',updated_at=NOW() WHERE worker_id=$1", [workerId, status]);
      // 案件必備證照接訓練中心（第 10 項）：批次 issued（名單內）／CAV 核准 → 已取得，送件中 → 考照中。
      const submittedNames = evidence.enrolled_classes.filter(item => item.submitted && !item.issued).map(item => item.certification_name).filter(Boolean);
      if (submittedNames.length) await advanceCaseCertificationsFromTraining(run, workerId, { certificationNames: submittedNames, stage: 'assessment' });
      const issuedNames = evidence.enrolled_classes.filter(item => item.issued).map(item => item.certification_name).filter(Boolean);
      if (issuedNames.length || cav?.approved) {
        await advanceCaseCertificationsFromTraining(run, workerId, { certificationNames: issuedNames, cavApproved: Boolean(cav?.approved) });
      }
      // 個人紀錄投影到案件必備證照（可退回）；advance 是並行期舊證據的往前推進，兩者並存不衝突。
      await projectCertificationRecordsToCases(run, workerId);
      // The existing worker health trigger projects this value onto open cases.
      const detail = evidenceWarning ? `${status}（學習證據未達標：${(evidenceReasons || []).join(',')}，中心可確認放行）` : status;
      await client.query(`INSERT INTO hr_case_activity(case_id,actor_email,action,detail)
        SELECT c.id,'system','訓練狀態自動更新',$2 FROM hr_cases c WHERE c.worker_id=$1 AND c.status<>'closed'`, [workerId, detail]);
      await refresh(run, workerId, { openOnly: true });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('hr_training_auto_sync_failed', error?.code || error?.name || 'Error');
    } finally { client.release(); }
  }
}

export function startTrainingStatusJob({ intervalMs = 15 * 60 * 1000, firstDelayMs = 60 * 1000 } = {}) {
  if (globalThis.__hrTrainingStatusJob) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await syncTrainingStatuses(); }
    catch (error) { console.error('hr_training_status_job_failed', error?.code || error?.name || 'Error'); }
    finally { running = false; }
  };
  const first = setTimeout(tick, firstDelayMs);
  const repeat = setInterval(tick, intervalMs);
  globalThis.__hrTrainingStatusJob = { first, repeat };
  first.unref?.(); repeat.unref?.();
}

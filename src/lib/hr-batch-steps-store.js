// 跨案件批次步驟（第四輪第 10 項）：整班 OEC／整批入境登錄——同一步驟＋日期
// 一次套多個案件，單一交易、逐案權限檢查（與單案 application-step 相同口徑），
// 不合格的案件跳過並回報。actual_entry 批次登錄同樣觸發在台待辦＋通知雇主。
import { validateBatchSteps, postArrivalTasks } from './hr-batch-ops.js';
import { canManageStep, STEP_OWNERS, OWNER_LABELS } from './hr-case-flow.js';
import { caseTaiwanAgencySql } from './hr-case-agency.js';
import { WORKER_PROGRESS_STEPS } from './hr-worker-progress.js';

const fail = (status, error) => ({ status, body: { error } });

// 實際入境登錄後：在台待辦自動建立（同名待辦未完成時不重複建）。
export async function ensurePostArrivalTasks(client, caseId, actualEntryOn) {
  let created = 0;
  for (const task of postArrivalTasks(actualEntryOn)) {
    const inserted = await client.query(`INSERT INTO hr_case_tasks(case_id,title,category,due_date,notes)
      SELECT $1,$2,$3,$4::date,$5
      WHERE NOT EXISTS(SELECT 1 FROM hr_case_tasks WHERE case_id=$1 AND title=$2 AND status<>'done')
      RETURNING id`, [caseId, task.title, task.category, task.dueDate, '實際入境登錄後自動建立']);
    created += inserted.rowCount || inserted.rows?.length || 0;
  }
  return created;
}

/**
 * deps（測試注入）：{ refreshWorkerCases, notifyEntry }
 * notifyEntry({ caseId, workerId, employerId, twAgencyId, phAgencyId, who, employer, when })
 */
export async function applyBatchSteps(pool, principal, body, actor, deps = {}) {
  const parsed = validateBatchSteps(body);
  if (parsed.error) return fail(400, parsed.error);
  const { caseIds, stepKey, startedOn, completedOn, note } = parsed;
  if (!canManageStep(principal?.role, principal?.agency_type, stepKey)) {
    return fail(403, `「${WORKER_PROGRESS_STEPS.find(([key]) => key === stepKey)?.[1] || stepKey}」由${OWNER_LABELS[STEP_OWNERS[stepKey]] || '指定單位'}辦理。`);
  }
  const label = WORKER_PROGRESS_STEPS.find(([key]) => key === stepKey)?.[1] || stepKey;
  const client = await pool.connect();
  const results = [];
  const touchedWorkers = new Set();
  const entryNotices = [];
  try {
    await client.query('BEGIN');
    for (const caseId of caseIds) {
      await client.query('SAVEPOINT batch_step');
      try {
        const saved = await client.query(`INSERT INTO hr_application_steps(case_id,step_key,label,started_on,completed_on,note,updated_by,updated_at)
          SELECT c.id,$2,$3,$4,$5,$6,$7,NOW() FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id
          JOIN hr_employers e ON e.id=c.employer_id
          WHERE c.id=$1 AND c.status<>'closed' AND ($8::text='admin' OR ($8::text='agency' AND (($10::text='philippines' AND w.agency_id=$9) OR ($10::text='taiwan' AND ${caseTaiwanAgencySql()}=$9))))
          ON CONFLICT(case_id,step_key) DO UPDATE SET started_on=EXCLUDED.started_on,completed_on=EXCLUDED.completed_on,
            note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING *`,
          [caseId, stepKey, label, startedOn, completedOn, note, actor, principal.role, principal.agency_id || null, principal.agency_type || null]);
        if (!saved.rowCount) {
          await client.query('ROLLBACK TO SAVEPOINT batch_step');
          results.push({ caseId, ok: false, error: '找不到可管理的案件。' });
          continue;
        }
        await client.query(`INSERT INTO hr_worker_progress_steps(worker_id,step_key,started_on,completed_on,note,detail,updated_by,updated_at)
          SELECT c.worker_id,s.step_key,s.started_on,s.completed_on,s.note,s.detail,s.updated_by,NOW()
          FROM hr_application_steps s JOIN hr_cases c ON c.id=s.case_id WHERE s.id=$1 AND c.status<>'closed'
          ON CONFLICT(worker_id,step_key) DO UPDATE SET started_on=EXCLUDED.started_on,completed_on=EXCLUDED.completed_on,
            note=EXCLUDED.note,detail=EXCLUDED.detail,updated_by=EXCLUDED.updated_by,updated_at=NOW()`, [saved.rows[0].id]);
        const info = (await client.query(`SELECT c.worker_id,c.employer_id,w.name AS worker_name,w.agency_id AS ph_agency_id,
            e.name AS employer_name,${caseTaiwanAgencySql()} AS tw_agency_id
          FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`, [caseId])).rows[0];
        if (stepKey === 'actual_entry' && completedOn) await ensurePostArrivalTasks(client, caseId, completedOn);
        await client.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) VALUES($1,$2,$3,$4)',
          [caseId, actor, '批次更新申請程序', `${label} · ${completedOn || startedOn}`]);
        await client.query('RELEASE SAVEPOINT batch_step');
        if (info?.worker_id) touchedWorkers.add(Number(info.worker_id));
        if (info && ['expected_entry', 'actual_entry'].includes(stepKey) && completedOn) {
          entryNotices.push({ caseId, workerId: info.worker_id, employerId: info.employer_id,
            twAgencyId: info.tw_agency_id, phAgencyId: info.ph_agency_id,
            who: info.worker_name, employer: info.employer_name, when: completedOn, stepKey });
        }
        results.push({ caseId, ok: true });
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT batch_step').catch(() => {});
        results.push({ caseId, ok: false, error: '套用失敗，請重新整理後再試。' });
        console.error('hr_batch_step_item_failed', caseId, error?.code || error?.name || 'Error');
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  for (const workerId of touchedWorkers) {
    if (deps.refreshWorkerCases) await deps.refreshWorkerCases(workerId).catch(() => {});
  }
  for (const notice of entryNotices) {
    if (deps.notifyEntry) deps.notifyEntry(notice);
  }
  const done = results.filter(row => row.ok).length;
  return { status: 200, body: { ok: true, done, failed: results.length - done, results } };
}

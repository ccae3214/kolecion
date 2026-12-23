import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CERT_RECORD_STATUSES, recordStatusFromBatch, caseStatusFromRecord, recordStatusFromCaseStatus,
  deriveCertification, certificationRecordsWithoutBatchEntry,
  upsertCertificationRecord, syncBatchCertificationRecords, syncCavCertificationRecord,
  syncManualCertificationRecord, projectCertificationRecordsToCases,
} from '../src/lib/hr-certification-record.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 第 14 項：個人取證紀錄是單一事實來源 ----

test('證據映射：批次／個人結果／案件狀態互轉，未過優先於已發證', () => {
  assert.deepEqual(CERT_RECORD_STATUSES, ['pending', 'assessment', 'obtained', 'failed', 'revoked']);
  assert.equal(recordStatusFromBatch('issued', 'passed'), 'obtained');
  assert.equal(recordStatusFromBatch('issued', 'pending'), 'obtained');
  assert.equal(recordStatusFromBatch('issued', 'failed'), 'failed', '名單內未過者不取證');
  assert.equal(recordStatusFromBatch('submitted', 'passed'), 'assessment', '通過但未發證不提前取證');
  assert.equal(recordStatusFromBatch('preparing', 'pending'), 'pending');
  assert.equal(caseStatusFromRecord('obtained'), 'obtained');
  assert.equal(caseStatusFromRecord('revoked'), 'training', '撤銷後案件退回訓練中，不假裝已取得');
  assert.equal(caseStatusFromRecord('failed'), 'assessment');
  assert.equal(recordStatusFromCaseStatus('obtained'), 'obtained');
  assert.equal(recordStatusFromCaseStatus('not_started'), 'pending');
});

test('推導：certified／案件證照都由個人紀錄決定並標來源', () => {
  const records = [
    { status: 'assessment', source: 'batch', case_certification_name: 'Caregiving NC2', issued_date: '' },
    { status: 'obtained', source: 'cav_document', case_certification_name: 'Caregiving NC2', issued_date: '2026-12-20' },
  ];
  const derived = deriveCertification(records, { caseCertificationName: 'Caregiving NC2' });
  assert.equal(derived.certified, true);
  assert.equal(derived.caseStatus, 'obtained');
  assert.equal(derived.issuedDate, '2026-12-20');

  const revoked = deriveCertification(
    [{ status: 'revoked', source: 'batch', case_certification_name: 'Caregiving NC2' }],
    { caseCertificationName: 'Caregiving NC2' });
  assert.equal(revoked.certified, false, '更正撤銷後不再取證，狀態退得回去');
  assert.equal(revoked.caseStatus, 'training');

});

test('upsert：source_key 冪等、更正過的紀錄不被證據同步覆寫、force 才覆寫', async () => {
  const calls = [];
  const runner = { query: async (sql, params) => { calls.push([sql, params]); return { rows: [{ id: 1 }] }; } };
  await upsertCertificationRecord(runner, {
    workerId: 7, certificationName: 'Caregiving NC2', status: 'obtained',
    source: 'batch', sourceKey: 'batch:3:worker:7',
  });
  const [sql, params] = calls[0];
  assert.match(sql, /ON CONFLICT \(source_key\) DO UPDATE/);
  assert.match(sql, /corrected_at IS NULL THEN EXCLUDED\.status ELSE hr_tc_certification_records\.status/,
    '更正過的紀錄狀態不被證據同步推回去');
  assert.equal(params[5], 'Caregiving NC2', '證照名稱自動對照案件必備證照');
  assert.equal(params[11], false);

  await syncManualCertificationRecord(runner, 7, { certificationName: '', status: 'revoked', source: 'manual' });
  assert.equal(calls[1][1][10], 'manual:worker:7:training-status');
  assert.equal(calls[1][1][11], true, '手動來源是明確操作，force 覆寫');
  assert.equal(await upsertCertificationRecord(runner, { workerId: 7, status: 'bogus', sourceKey: 'x' }), null);
});

test('批次同步：名單各一筆個人紀錄，移除名單者標 revoked（可退）', async () => {
  const calls = [];
  const runner = { query: async (sql, params) => {
    calls.push([sql, params]);
    if (sql.includes('FROM hr_tc_batches b')) {
      return { rows: [{ id: 3, class_id: 5, center_id: 1, status: 'issued', has_roster: true,
        certificate_issue_date: '2026-12-20', certification_name: 'Caregiving NC2' }] };
    }
    if (sql.includes('FROM hr_tc_batch_students')) {
      return { rows: [
        { worker_id: 7, result: 'passed', certificate_no: 'CERT-7' },
        { worker_id: 8, result: 'failed', certificate_no: '' },
      ] };
    }
    if (sql.includes("SET status = 'revoked'")) return { rows: [{ worker_id: 9 }] };
    return { rows: [{ id: 1 }] };
  } };
  const affected = await syncBatchCertificationRecords(runner, 3);
  assert.deepEqual(affected.sort(), [7, 8, 9], '含被移除名單而撤銷的人');
  const upserts = calls.filter(([sql]) => sql.includes('INSERT INTO hr_tc_certification_records'));
  assert.equal(upserts[0][1][6], 'obtained');
  assert.equal(upserts[0][1][7], 'CERT-7');
  assert.equal(upserts[1][1][6], 'failed', '已發證批次的未過者是 failed 不是 obtained');
  const revoke = calls.find(([sql]) => sql.includes("SET status = 'revoked'"));
  assert.match(revoke[0], /corrected_at IS NULL/, '更正過的紀錄不被名單移除自動撤銷');
  assert.deepEqual(revoke[1], [3, [7, 8]]);
});

test('CAV 同步：核准 obtained、退回 pending，來源標 cav_document', async () => {
  const calls = [];
  const runner = { query: async (sql, params) => { calls.push(params); return { rows: [{}] }; } };
  await syncCavCertificationRecord(runner, 7, true);
  assert.equal(calls[0][6], 'obtained');
  assert.equal(calls[0][9], 'cav_document');
  assert.equal(calls[0][10], 'cav:worker:7');
  await syncCavCertificationRecord(runner, 7, false);
  assert.equal(calls[1][6], 'pending', 'CAV 退回後個人紀錄跟著退');
});

test('投影案件證照：可往前也可退回；唯讀投影一律以個人紀錄為準；無紀錄不動', async () => {
  const updates = [];
  const makeRunner = records => ({ query: async (sql, params) => {
    if (sql.includes('FROM hr_tc_certification_records')) return { rows: records };
    if (sql.includes('FROM hr_case_certifications')) {
      return { rows: [{ id: 11, name: 'Caregiving NC2', status: 'obtained' }] };
    }
    updates.push(params);
    return { rows: [] };
  } });
  // 更正撤銷 → 案件從已取得退回訓練中，updated_by 標推導來源。
  assert.equal(await projectCertificationRecordsToCases(makeRunner([
    { status: 'revoked', source: 'batch', case_certification_name: 'Caregiving NC2' },
  ]), 7), 1);
  assert.deepEqual(updates.at(-1), [11, 'training']);
  // 只有 pending 也投影（第二輪第 14 項唯讀投影）：手動已取得本身就是一筆
  // case_certification 個人紀錄，推導取較後狀態，不會被 pending 批次紀錄拉回去；
  // 真的只有 pending 時案件就退回訓練中，不保留舊雙寫的已取得。
  assert.equal(await projectCertificationRecordsToCases(makeRunner([
    { status: 'pending', source: 'batch', case_certification_name: 'Caregiving NC2' },
  ]), 7), 1);
  assert.deepEqual(updates.at(-1), [11, 'training']);
  assert.equal(await projectCertificationRecordsToCases(makeRunner([
    { status: 'pending', source: 'batch', case_certification_name: 'Caregiving NC2' },
    { status: 'obtained', source: 'case_certification', case_certification_name: 'Caregiving NC2' },
  ]), 7), 0, '手動已取得紀錄撐著，pending 不拉回');
  // 沒有個人紀錄的舊案件維持手動值（並行期相容）。
  assert.equal(await projectCertificationRecordsToCases(makeRunner([]), 7), 0);
});

test('schema 與 backfill：冪等、標來源、舊資料相容、手動 certified 不假設證照種類', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_certification_records/);
  assert.match(schema, /status TEXT NOT NULL DEFAULT 'pending' CHECK \(status IN \('pending','assessment','obtained','failed','revoked'\)\)/);
  assert.match(schema, /source_key TEXT NOT NULL UNIQUE/);
  assert.match(schema, /corrected_at TIMESTAMPTZ/);
  assert.match(schema, /'backfill_batch', 'batch:' \|\| b\.id \|\| ':worker:' \|\| bs\.worker_id/);
  assert.match(schema, /NOT b\.has_roster AND b\.status IN \('submitted','issued'\)/, '舊批次無名單全班 backfill');
  assert.match(schema, /'backfill_cav', 'cav:worker:' \|\| worker_id/);
  assert.match(schema, /'backfill_case'/);
  assert.match(schema, /'backfill_manual',\s*\n?\s*'manual:worker:' \|\| h\.worker_id \|\| ':training-status'/);
  assert.match(schema, /ON CONFLICT \(source_key\) DO NOTHING/, 'backfill 冪等且不覆寫更正');
  assert.match(schema, /to_regclass\('hr_worker_documents'\)/, '文件表不存在時不擋 schema');
});

test('推導接線：evidence 個人紀錄優先、更正擋舊證據、auto-sync certified 可退', async () => {
  const evidence = await read('../src/lib/hr-training-evidence.js');
  assert.match(evidence, /recordForClassSql\('obtained'\)/);
  assert.match(evidence, /NOT b\.has_roster OR EXISTS\(SELECT 1 FROM hr_tc_batch_students bs/, '並行期舊證據 fallback 保留');
  assert.match(evidence, /r\.corrected_at IS NOT NULL AND r\.status<>'obtained'/, '更正退回後舊證據不得推回取證');
  assert.match(evidence, /AS certification_records/);
  assert.match(evidence, /AS certification_source/);

  const sync = await read('../src/lib/hr-training-auto-sync.js');
  assert.match(sync, /syncBatchCertificationRecords/);
  assert.match(sync, /projectCertificationRecordsToCases/);
  assert.match(sync, /const retreat = current\?\.training_status === 'certified'/);
  assert.match(sync, /NOT EXISTS\(SELECT 1 FROM hr_tc_certification_records r/, 'certified 且無 obtained 紀錄者進候選退狀態');
});

test('更正 API 與 UI：權限不放寬、退回必填原因、記操作紀錄、三語', async () => {
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /resource === 'certification-record'/);
  assert.match(route, /沒有權限更正其他訓練中心的取證紀錄/);
  assert.match(route, /退回或撤銷取證必須填寫更正原因/);
  assert.match(route, /corrected_by=\$5, correction_note=\$6, corrected_at=NOW\(\)/);
  assert.match(route, /resource: 'certification-record'/, '更正記操作紀錄');
  assert.match(route, /certificationRecords/, 'GET 回傳個人紀錄');
  assert.match(route, /derived_certificate_issue_date/, '班別取證日推導欄位');
  assert.match(route, /批次刪除/, '刪批次個人紀錄標 revoked');

  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.match(workspace, /correctionModal/);
  assert.match(workspace, /個人取證紀錄/);
  assert.match(workspace, /Personal record/);
  assert.match(workspace, /Personal na rekord/, '三語同步');
  assert.match(workspace, /更正／退回/);
  assert.match(workspace, /derived_certificate_issue_date/);

  const hrRoute = await read('../src/app/api/hr/route.js');
  assert.match(hrRoute, /syncCavCertificationRecord\(client, item\.worker_id, decision === 'approved'\)/);
  assert.match(hrRoute, /syncManualCertificationRecord\(client, owner\[0\]\.worker_id/, '個人紀錄與投影同交易寫入（盲點 15）');
  assert.match(hrRoute, /training_certification_source/);
  assert.match(hrRoute, /certificate_issue_source/);
});

test('非批次來源入口：批次名單外紀錄全挑出（CAV／手動／案件／移出名單／批次已刪），名單內不重複列', () => {
  const batches = [
    { id: 3, class_id: 5, has_roster: true },
    { id: 4, class_id: 6, has_roster: false },
  ];
  const batchStudents = [{ batch_id: 3, worker_id: 7 }];
  const enrollments = [{ class_id: 6, worker_id: 8 }, { class_id: 5, worker_id: 9 }];
  const records = [
    { id: 1, worker_id: 7, batch_id: 3, source: 'batch' },
    { id: 2, worker_id: 8, batch_id: 4, source: 'backfill_batch' },
    { id: 3, worker_id: 9, batch_id: null, source: 'cav_document' },
    { id: 4, worker_id: 9, batch_id: null, source: 'manual' },
    { id: 5, worker_id: 10, batch_id: null, source: 'case_certification' },
    { id: 6, worker_id: 11, batch_id: null, source: 'backfill_cav' },
    { id: 7, worker_id: 12, batch_id: null, source: 'backfill_manual' },
    { id: 8, worker_id: 13, batch_id: null, source: 'backfill_case' },
    // 已移出批次名單：batch_id 還在，但批次明細沒有他的列。
    { id: 9, worker_id: 14, batch_id: 3, source: 'batch' },
    // 批次已刪除：batch_id 被 SET NULL，來源仍是 batch。
    { id: 10, worker_id: 15, batch_id: null, source: 'batch' },
  ];
  const other = certificationRecordsWithoutBatchEntry(records, batches, batchStudents, enrollments);
  assert.deepEqual(other.map(row => row.id), [3, 4, 5, 6, 7, 8, 9, 10],
    '非批次來源與名單外紀錄都要有更正入口；名單內（含舊批次全班）不重複列');
  assert.deepEqual(certificationRecordsWithoutBatchEntry([], batches, batchStudents, enrollments), []);
  assert.deepEqual(certificationRecordsWithoutBatchEntry(records).map(row => row.id),
    records.map(row => row.id), '沒有批次資料時全部列出，不漏');
});

test('非批次來源 UI／API 接線：同 modal、權限不放寬、管理員看得到未歸屬紀錄、三語', async () => {
  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.match(workspace, /certificationRecordsWithoutBatchEntry\(certificationRecords, batches, batchStudents, enrollments\)/);
  assert.match(workspace, /其他來源取證紀錄/);
  assert.match(workspace, /Certification records from other sources/);
  assert.match(workspace, /Mga rekord ng sertipikasyon mula sa ibang pinagmulan/, '三語同步');
  assert.match(workspace, /未歸屬中心/);
  assert.match(workspace, /Not assigned to a center/);
  assert.match(workspace, /Hindi nakatalaga sa sentro/, '三語同步');
  // 批次學員列與其他來源清單共用同一個更正 modal（兩處呼叫 correctionModal）。
  assert.equal((workspace.match(/onClick=\{\(\) => correctionModal\(/g) || []).length, 2,
    '批次列與非批次清單都開同一個更正／退回 modal');

  const route = await read('../src/app/api/hr/training-center/route.js');
  // GET：中心只看本中心／本中心學員；未歸屬且未報名任何班別的紀錄只有管理員（$2=!ctx.self）看得到。
  assert.match(route, /\$2::boolean AND r\.center_id IS NULL/);
  assert.match(route, /\[center\.id, !ctx\.self\]/);
  assert.match(route, /AS unassigned/);
  // 更正 API 權限與保護不變：跨中心 403、退回必填原因、記操作紀錄、corrected_at 防同步覆寫。
  assert.match(route, /ctx\.self && Number\(record\.center_id\) !== Number\(ctx\.centerId\) && !record\.enrolled_here/);
  assert.match(route, /沒有權限更正其他訓練中心的取證紀錄/);
  assert.match(route, /退回或撤銷取證必須填寫更正原因/);
  assert.match(route, /corrected_by=\$5, correction_note=\$6, corrected_at=NOW\(\)/);
  assert.match(route, /resource: 'certification-record'/);
  // GET 的 Promise.all 不得有空洞（,, 會讓 attendance／completionCertificates 對錯位）。
  assert.doesNotMatch(route, /\}\),,/);
});

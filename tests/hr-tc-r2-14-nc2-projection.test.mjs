import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  deriveCaseCertification, actualIssuedDateFor,
  upsertCertificationRecord, syncBatchCertificationRecords,
  syncCavCertificationRecord, syncManualCertificationRecord,
  projectCertificationRecordsToCases,
} from '../src/lib/hr-certification-record.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 訓練中心第二輪第 14 項：案件 NC2 改唯讀投影 ----

test('唯讀投影：有個人紀錄一律讀個人紀錄，無紀錄才用舊案件值 fallback', () => {
  const records = [
    { status: 'pending', source: 'batch', case_certification_name: 'Caregiving NC2', certificate_no: '', issued_date: '' },
    { status: 'obtained', source: 'cav_document', case_certification_name: 'Caregiving NC2', certificate_no: 'NC2-9', issued_date: '2026-12-20' },
    { status: 'obtained', source: 'manual', case_certification_name: 'Cookery NC2', certificate_no: 'CK-1', issued_date: '2026-01-01' },
  ];
  const projected = deriveCaseCertification(records,
    { caseCertificationName: 'Caregiving NC2', legacyStatus: 'training' });
  assert.equal(projected.status, 'obtained');
  assert.equal(projected.hasPersonalRecord, true);
  assert.equal(projected.certificateNo, 'NC2-9');
  assert.equal(projected.issuedDate, '2026-12-20');

  // 個人紀錄已撤銷、案件列還停在舊雙寫的 obtained：投影退回訓練中。
  const revoked = deriveCaseCertification(
    [{ status: 'revoked', source: 'batch', case_certification_name: 'Caregiving NC2' }],
    { caseCertificationName: 'Caregiving NC2', legacyStatus: 'obtained' });
  assert.equal(revoked.status, 'training');

  // 完全沒有個人紀錄的舊案件：保留舊值，不假裝未開始。
  const legacy = deriveCaseCertification([],
    { caseCertificationName: 'Caregiving NC2', legacyStatus: 'assessment' });
  assert.equal(legacy.status, 'assessment');
  assert.equal(legacy.hasPersonalRecord, false);
});

test('issued_date 填實際日期：已取得未帶日期填今天，未取得不發明日期', async () => {
  assert.equal(actualIssuedDateFor('obtained', null, '2026-12-22'), '2026-12-22');
  assert.equal(actualIssuedDateFor('obtained', '2026-12-01', '2026-12-22'), '2026-12-01');
  assert.equal(actualIssuedDateFor('pending', null, '2026-12-22'), null);

  const calls = [];
  const runner = { query: async (sql, params) => { calls.push([sql, params]); return { rows: [{ id: 1 }] }; } };
  await syncManualCertificationRecord(runner, 7, {
    certificationName: 'Caregiving NC2', status: 'obtained', source: 'case_certification',
    certificateNo: 'NC2-7', today: '2026-12-22',
  });
  assert.equal(calls[0][1][7], 'NC2-7', '證號寫個人紀錄');
  assert.equal(calls[0][1][8], null, '未帶實際日期不假裝明確日期');
  assert.equal(calls[0][1][12], '2026-12-22', '新紀錄以今天為實際日期 fallback');
  assert.match(calls[0][0], /COALESCE\(\$9,CASE WHEN \$7='obtained' THEN \$13::date END\)/,
    '已取得新紀錄填今天，既有實際日期不被重存覆寫');
  await syncManualCertificationRecord(runner, 7, {
    certificationName: 'Caregiving NC2', status: 'obtained', source: 'case_certification',
    issuedDate: '2026-11-30', today: '2026-12-22',
  });
  assert.equal(calls[1][1][8], '2026-11-30', '帶實際日期用實際日期');
  assert.equal(calls[1][1][7], null, '未帶證號不動既有編號');
  // upsert 守衛：重同步不移動已填的實際日期；force 明確日期／重新 obtained 才更新。
  assert.match(calls[0][0], /COALESCE\(hr_tc_certification_records\.issued_date,/);
  assert.match(calls[0][0], /EXCLUDED\.status = 'obtained' AND hr_tc_certification_records\.status <> 'obtained'/);
  assert.match(calls[0][0], /\$8::text IS NULL THEN hr_tc_certification_records\.certificate_no/);

  await syncCavCertificationRecord(runner, 7, true, { today: '2026-12-22' });
  assert.equal(calls[2][1][8], '2026-12-22', 'CAV 核准填核准當天為實際日期');
});

test('批次同步：issued_date 用批次實際發證日，不用班別預計日', async () => {
  const makeRunner = batch => {
    const calls = [];
    return { calls, runner: { query: async (sql, params) => {
      calls.push([sql, params]);
      if (sql.includes('FROM hr_tc_batches b')) return { rows: [batch] };
      if (sql.includes('FROM hr_tc_batch_students')) {
        return { rows: [{ worker_id: 7, result: 'passed', certificate_no: '' }] };
      }
      return { rows: [{ id: 1 }] };
    } } };
  };
  const withDate = makeRunner({ id: 3, class_id: 5, center_id: 1, status: 'issued', has_roster: true,
    batch_issued_date: '2026-12-10', certification_name: 'Caregiving NC2' });
  await syncBatchCertificationRecords(withDate.runner, 3, { today: '2026-12-22' });
  const upsert1 = withDate.calls.find(([sql]) => sql.includes('INSERT INTO hr_tc_certification_records'));
  assert.equal(upsert1[1][8], '2026-12-10', '中心填的實際發證日');
  assert.match(withDate.calls[0][0], /b\.issued_date/, '讀批次實際發證日');
  assert.doesNotMatch(withDate.calls[0][0], /certificate_issue_date/, '不再讀班別預計日');

  const noDate = makeRunner({ id: 3, class_id: 5, center_id: 1, status: 'issued', has_roster: true,
    batch_issued_date: null, certification_name: 'Caregiving NC2' });
  await syncBatchCertificationRecords(noDate.runner, 3, { today: '2026-12-22' });
  const upsert2 = noDate.calls.find(([sql]) => sql.includes('INSERT INTO hr_tc_certification_records'));
  assert.equal(upsert2[1][8], '2026-12-22', '舊批次沒填實際日期，轉發證同步當天');
});

test('案件 API：不再直接寫案件 status，先寫個人紀錄再投影，權限不放寬', async () => {
  const route = await read('../src/app/api/hr/route.js');
  const start = route.indexOf("if (body.type === 'certification')");
  const block = route.slice(start, route.indexOf("if (body.type === 'application-step'", start));
  assert.doesNotMatch(block, /UPDATE hr_case_certifications k SET status/,
    '案件列 status 不再被下拉直接寫入（消除雙寫）');
  assert.match(block, /syncManualCertificationRecord\(client, owner\[0\]\.worker_id/, '個人紀錄與投影同交易寫入（盲點 15）');
  assert.match(block, /projectCertificationRecordsToCases\(client, owner\[0\]\.worker_id\)/);
  assert.ok(block.indexOf('syncManualCertificationRecord') < block.indexOf('projectCertificationRecordsToCases'),
    '先寫個人紀錄再投影');
  assert.match(block, /UPDATE hr_case_certifications SET target_date=\$2,note=\$3/,
    '案件列只寫規劃欄位 target_date／note');
  // 權限與舊下拉相同：管理員／菲律賓仲介自己工作者／台灣仲介自己負責案件。
  assert.match(block, /\$2::text='admin'/);
  assert.match(block, /\$4::text='philippines' AND w\.agency_id=\$3/);
  assert.match(block, /\$4::text='taiwan'/);
  assert.match(block, /實際發證日期不可是未來日期/);
  // GET 唯讀投影＋舊資料 fallback 標記。
  assert.match(route, /deriveCaseCertification\(recordsByWorker/);
  assert.match(route, /status_source: projected\.hasPersonalRecord \? 'personal_records' : 'legacy_case'/);
});

test('批次 API／schema：實際發證日欄位、證號寫個人紀錄不寫批次列', async () => {
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /issued_date: issuedDate/, '批次存實際發證日');
  assert.match(route, /status === 'issued' && !issuedDate\) issuedDate = taipeiToday\(\)/,
    '已發證未填實際日期自動填今天');
  assert.match(route, /writeBatchCertificateNos/, '證號輸入寫個人紀錄');
  assert.match(route, /UPDATE hr_tc_certification_records\s*\n?\s*SET certificate_no=\$3/);
  assert.doesNotMatch(route, /DO UPDATE SET result=EXCLUDED\.result,certificate_no=EXCLUDED\.certificate_no/,
    '批次列不再寫證號（消除雙寫）');
  assert.match(route, /COALESCE\(NULLIF\(rec\.certificate_no,''\), bs\.certificate_no\)/,
    '名單證號讀個人紀錄、舊批次列只作 fallback');

  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /ALTER TABLE hr_tc_batches ADD COLUMN IF NOT EXISTS issued_date DATE/);
  assert.match(schema, /CASE_CERT_PROJECTION_WATERMARK/, '一次性收斂水位');
  assert.match(schema, /NOT EXISTS \(SELECT 1 FROM hr_tc_certification_records r\s*\n?\s*WHERE r\.worker_id=c\.worker_id AND r\.case_certification_name=k\.name\)/,
    '已有個人紀錄（含撤銷）不補 backfill，不復活');
  assert.match(schema, /SET status = d\.projected, updated_by = 'system:cert-record'/,
    '存量案件狀態重投影一次');
});

test('UI：案件入口共用元件（成員端＋管理員代入）、批次名單結果／證號輸入＋狀態唯讀、三語', async () => {
  const component = await read('../src/components/HrCaseCertifications.jsx');
  assert.match(component, /個人取證紀錄/);
  assert.match(component, /Personal certification record/);
  assert.match(component, /personal na rekord/i, '三語同步');
  assert.match(component, /實際發證日期/);
  assert.match(component, /Actual issue date/);
  assert.match(component, /Aktwal na petsa ng paglabas/);
  assert.match(component, /type: 'certification'/, '寫個人紀錄入口沿用同一 API 與權限');

  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /<HrCaseCertifications cases=\{workerCases\}/, '仲介／雇主／工作者面共用');
  assert.doesNotMatch(portal, /CERTIFICATION_LABELS/, '舊案件下拉已拿掉');

  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /<HrCaseCertifications cases=\{data\.cases/, '管理員代入版同一入口（平行面不漏）');

  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.match(workspace, /實際發證日期（已發證時填，未填自動填今天）/);
  assert.match(workspace, /Actual issue date \(when issued; blank defaults to today\)/);
  assert.match(workspace, /Aktwal na petsa ng paglabas \(kapag na-issue/);
  assert.match(workspace, /certificateNo: event\.target\.value/, '批次名單證號可輸入');
  assert.match(workspace, /edit\.certificateNo !== undefined \? \{ certificateNo: edit\.certificateNo \}/,
    '單列儲存送證號');
  assert.match(workspace, /批次狀態/, '批次辦理狀態與個人取證狀態分開標示');
  assert.match(workspace, /certStatusText\(record\.status\)/, '名單狀態唯讀讀個人紀錄');
});

test('投影：手動已取得紀錄撐著時 pending 批次紀錄不拉回', async () => {
  const updates = [];
  const runner = { query: async (sql, params) => {
    if (sql.includes('FROM hr_tc_certification_records')) return { rows: [
      { status: 'pending', source: 'batch', case_certification_name: 'Caregiving NC2' },
      { status: 'obtained', source: 'case_certification', case_certification_name: 'Caregiving NC2' },
    ] };
    if (sql.includes('FROM hr_case_certifications')) {
      return { rows: [{ id: 11, name: 'Caregiving NC2', status: 'obtained' }] };
    }
    updates.push(params);
    return { rows: [] };
  } };
  assert.equal(await projectCertificationRecordsToCases(runner, 7), 0);
  assert.deepEqual(updates, []);
});

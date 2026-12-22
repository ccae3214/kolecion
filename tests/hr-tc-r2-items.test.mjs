import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { migrationWatermarkDone, markMigrationWatermark } from '../src/lib/hr-migration-watermark.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('水位：同版本已寫入就跳過，未寫入或版本不同才跑；寫入是 upsert', async () => {
  const calls = [];
  const runWith = version => async (sql, params) => {
    calls.push([sql, params]);
    if (sql.startsWith('SELECT version FROM hr_migration_watermarks')) {
      return { rows: version ? [{ version }] : [] };
    }
    return { rows: [] };
  };
  assert.equal(await migrationWatermarkDone(runWith('v1'), 'k', 'v1'), true);
  assert.equal(await migrationWatermarkDone(runWith('v0'), 'k', 'v1'), false);
  assert.equal(await migrationWatermarkDone(runWith(null), 'k', 'v1'), false);
  await markMigrationWatermark(runWith(null), 'k', 'v1', 'detail');
  const insert = calls.find(([sql]) => sql.includes('INSERT INTO hr_migration_watermarks'));
  assert.deepEqual(insert[1], ['k', 'v1', 'detail']);
  assert.match(insert[0], /ON CONFLICT\(key\) DO UPDATE/);
});

test('接線：backfill 與字卡合併都有水位守衛，字卡 DELETE 有 id 決勝', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /migrationWatermarkDone\(pool\.query\.bind\(pool\), FLASHCARD_MERGE_WATERMARK\.key/);
  assert.match(schema, /migrationWatermarkDone\(pool\.query\.bind\(pool\), CERT_BACKFILL_WATERMARK\.key/);
  assert.match(schema, /markMigrationWatermark\(pool\.query\.bind\(pool\), FLASHCARD_MERGE_WATERMARK\.key/);
  assert.match(schema, /markMigrationWatermark\(pool\.query\.bind\(pool\), CERT_BACKFILL_WATERMARK\.key/);
  assert.match(schema, /AND b\.id < a\.id/, '完全相同列以 id 決勝，保留最小 id');
  // content-refresh 共用同一套水位表定義，不再各寫一份。
  const refresh = await read('../src/lib/hr-tc-course-refresh-store.js');
  assert.match(refresh, /from '.\/hr-migration-watermark\.js'/);
});

import { studentPace } from '../src/lib/hr-training-auto-status.js';

test('學員配速：距結訓／還差單元／每天幾個，與中心風險同分母', () => {
  assert.deepEqual(
    studentPace({ totalUnits: 23, doneUnits: 5, endDate: '2026-12-28', today: '2026-12-22' }),
    { totalUnits: 23, doneUnits: 5, remainingUnits: 18, daysLeft: 6, unitsPerDay: 3, overdue: false, done: false });
  // 不整除向上取整：每天至少做滿這個數才來得及。
  assert.equal(studentPace({ totalUnits: 10, doneUnits: 3, endDate: '2026-12-25', today: '2026-12-22' }).unitsPerDay, 3);
  // 結訓日今天／已過：剩餘全部今天補完；已過標 overdue。
  assert.equal(studentPace({ totalUnits: 10, doneUnits: 8, endDate: '2026-12-22', today: '2026-12-22' }).unitsPerDay, 2);
  const overdue = studentPace({ totalUnits: 10, doneUnits: 8, endDate: '2026-12-20', today: '2026-12-22' });
  assert.equal(overdue.overdue, true);
  assert.equal(overdue.daysLeft, -2);
  // 全部完成與無結訓日不編造。
  assert.equal(studentPace({ totalUnits: 10, doneUnits: 10, endDate: '2026-12-20', today: '2026-12-22' }).done, true);
  assert.equal(studentPace({ totalUnits: 10, doneUnits: 10, endDate: '2026-12-20', today: '2026-12-22' }).overdue, false);
  assert.equal(studentPace({ totalUnits: 10, doneUnits: 1, endDate: '', today: '2026-12-22' }).unitsPerDay, null);
});

test('接線：今日任務逐門配速＋三指標燈號，pace API 只回本人報名', async () => {
  const training = await read('../src/components/HrWorkerTraining.jsx');
  assert.match(training, /learning\?pace=1/);
  assert.match(training, /studentPace\(/);
  assert.match(training, /距結訓/);
  assert.match(training, /每天至少完成/);
  assert.match(training, /COMPLETION_EVIDENCE_THRESHOLDS/);
  assert.match(training, /courses\.map\(course => \{/);
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.match(learning, /params\.get\('pace'\)/);
  assert.match(learning, /WHERE e\.worker_id=\$1/);
});

import { nudgeNoticeText, NUDGE_KINDS } from '../src/lib/hr-tc-nudge.js';
import { classSoonCtaText } from '../src/lib/hr-member-notices.js';

test('催簽同意書：kind=consent 三語文案、後端擋已簽者、中心看得到簽署狀態', async () => {
  assert.ok(NUDGE_KINDS.includes('consent'));
  const row = { class_name: 'A1-1', course_name: '中文 A1', center_name: '克雷迅訓練中心' };
  assert.match(nudgeNoticeText('consent', row, 'zh', '2026-12-22'), /同意書簽署提醒/);
  assert.match(nudgeNoticeText('consent', row, 'en', '2026-12-22'), /Consent form reminder/);
  assert.match(nudgeNoticeText('consent', row, 'tl', '2026-12-22'), /Paalala sa consent form/);
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /consent_signed_at/);
  assert.match(route, /kind === 'consent' && row\.consent_signed/);
  assert.match(route, /已簽署同意書，不需要催簽/);
  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.match(workspace, /同意書未簽/);
  assert.match(workspace, /nudgeOne\(item\.id, 'consent'/);
  assert.match(workspace, /一鍵催簽全部未簽/);
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /CHECK \(kind IN \('lagging','tuition','consent','documents'\)\)/); // 整合第 10 項 documents
});

test('開課提醒個人 CTA：依繳費／同意書狀態給下一步，三語', () => {
  assert.match(classSoonCtaText({ paid: false, consentSigned: false }, 'zh'), /還沒完成繳費[\s\S]*還沒簽署/);
  assert.match(classSoonCtaText({ paid: true, consentSigned: false }, 'en'), /not signed the Student Registration/);
  assert.doesNotMatch(classSoonCtaText({ paid: true, consentSigned: false }, 'en'), /tuition is not paid/);
  assert.match(classSoonCtaText({ paid: false, consentSigned: true }, 'tl'), /Hindi pa bayad/);
  assert.match(classSoonCtaText({ paid: true, consentSigned: true }, 'zh'), /已完成繳費與同意書簽署/);
  // 查不到同意書狀態不誤催。
  assert.doesNotMatch(classSoonCtaText({ paid: true, consentSigned: null }, 'zh'), /還沒簽署/);
});

test('發證書推播＋批次發全部＋UI 條件對齊 API（第二輪第 5 項）', async () => {
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /notifyCompletionCertificateIssued\(\{/);
  assert.match(route, /resource === 'completion-certificates-batch'/);
  assert.match(route, /issueCompletionCertificatesForClass/);
  assert.match(route, /alreadyIssued \+= 1/);
  assert.match(route, /error\.status === 409\) skipped \+= 1/);
  const notices = await read('../src/lib/hr-member-notices.js');
  assert.match(notices, /tcCompletionCertificate/);
  assert.match(notices, /export async function notifyCompletionCertificateIssued/);
  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  // UI 與 API 共用 certificateEligibility：提早取證（個人紀錄已取得，第 11、13 項）也顯示發證按鈕。
  assert.match(workspace, /certificateEligibility\(\{/);
  assert.match(workspace, /recordObtainedFor\(cls, item\.worker_id\)/);
  assert.match(workspace, /一鍵發全部結業證書/);
  assert.match(workspace, /completion-certificates-batch/);
});

test('刪手填欄位與死碼、假編輯、期限必填、active 語意（第二輪第 6 項）', async () => {
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /unit_hours/);
  assert.match(route, /derived_student_count/);
  assert.doesNotMatch(route, /body\.studentCount/);
  assert.match(route, /證照批次的班別建立後不可更改/);
  assert.match(route, /請填寫證照有效期限；若證照無期限，請勾選「無期限」/);
  assert.match(route, /證照已停用，不能新增或改掛課程/);
  assert.match(route, /課程已停用，不能用來開新班/);
  assert.match(route, /不能登記新的證照/);
  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.doesNotMatch(workspace, /studentCount|name: 'hours', label: '課程時數'/);
  assert.match(workspace, /disabled: Boolean\(record\)/);
  assert.match(workspace, /班別建立後不可更改/);
  assert.match(workspace, /name: 'noExpiry'/);
  assert.match(workspace, /停用＝不能用於新的課程/);
  assert.match(workspace, /課程停用＝不能用來開新班/);
  assert.match(workspace, /\{ label: '備註', wide: true, cell: row => row\.note/);
  const certRecord = await read('../src/lib/hr-certification-record.js');
  assert.doesNotMatch(certRecord, /CERT_RECORD_SOURCES|deriveClassIssueDate/);
  const schema = await read('../src/lib/hr-training-center.js');
  assert.doesNotMatch(schema, /hr_tc_attendance \([\s\S]{0,400}note TEXT/);
});

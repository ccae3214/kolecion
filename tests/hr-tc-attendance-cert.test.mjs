import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  attendanceSummary, attendanceSummaryOfRows, validateAttendanceRecords,
  attendanceDateInRange, certificateEligibility, completionCertificateNo,
} from '../src/lib/hr-tc-attendance.js';
import { learningEvidence, deriveTrainingStatus } from '../src/lib/hr-training-auto-status.js';
import { buildStudentProgress, completionExceptions } from '../src/lib/hr-tc-student-progress.js';
import { completionCertificateFileName } from '../src/lib/hr-tc-certificate-pdf-client.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 出席率：請假不計分母、無紀錄為 null（舊資料相容） ----
test('出席率：出席＋遲到計入、請假排除分母、無紀錄 null', () => {
  assert.deepEqual(attendanceSummary({ present: 8, absent: 1, late: 1, leave: 2 }),
    { present: 8, absent: 1, late: 1, leave: 2, sessions: 10, attended: 9, days: 0, percent: 90 });
  assert.equal(attendanceSummary({ present: 0, absent: 0, late: 0, leave: 3 }).percent, null);
  assert.equal(attendanceSummary().percent, null);
  assert.equal(attendanceSummaryOfRows([
    { status: 'present' }, { status: 'late' }, { status: 'absent' }, { status: 'leave' }, { status: 'bogus' },
  ]).percent, 67);
});

// ---- 結訓證據：出席率門檻只警告、不擋結訓；無出席紀錄不警告 ----
test('證據：出席率未滿 80% 列 attendance 原因；無紀錄或達標不警告', () => {
  const base = { totalUnits: 10, doneUnits: 10, quizTakenUnits: 10, quizPassedUnits: 10 };
  assert.equal(learningEvidence(base).met, true);
  assert.equal(learningEvidence({ ...base, attendanceSessions: 10, attendanceAttended: 8 }).met, true);
  const low = learningEvidence({ ...base, attendance_sessions: 10, attendance_attended: 7 });
  assert.equal(low.met, false);
  assert.deepEqual(low.reasons, ['attendance']);
  assert.equal(low.attendancePercent, 70);
  // 沒有單元但出席率低：仍警告（出席證據獨立判斷）；兩者都沒有：不警告。
  assert.deepEqual(learningEvidence({ totalUnits: 0, attendanceSessions: 5, attendanceAttended: 2 }).reasons, ['attendance']);
  assert.equal(learningEvidence({ totalUnits: 0 }).met, true);
});

test('推導：出席率未達標仍結訓，只標警告', () => {
  const warned = deriveTrainingStatus({
    manualStatus: 'in_progress', classes: [{ end: '2026-12-01', issued: false }],
    certificateApproved: false, today: '2026-12-22',
    evidence: { total_units: 10, done_units: 10, quiz_taken_units: 10, quiz_passed_units: 10, attendance_sessions: 10, attendance_attended: 5 },
  });
  assert.equal(warned.status, 'completed');
  assert.equal(warned.evidenceWarning, true);
  assert.deepEqual(warned.evidenceReasons, ['attendance']);
});

// ---- 學員進度：出席彙總進 evidence 與例外清單 ----
test('buildStudentProgress：出席彙總帶入學員與證據；例外清單含出席未達標者', () => {
  const groups = buildStudentProgress({
    classes: [{ id: 1, course_id: 10, name: 'A班', training_start_date: '2026-12-01', training_end_date: '2026-12-27' }],
    enrollments: [
      { id: 1, class_id: 1, worker_id: 7, worker_name: 'Ana' },
      { id: 2, class_id: 1, worker_id: 8, worker_name: 'Ben' },
    ],
    units: [{ id: 100, course_id: 10 }],
    progress: [{ worker_id: 7, unit_id: 100 }, { worker_id: 8, unit_id: 100 }],
    quizzes: [
      { worker_id: 7, unit_id: 100, attempts: 1, best_percent: 100, passed: true },
      { worker_id: 8, unit_id: 100, attempts: 1, best_percent: 100, passed: true },
    ],
    attendance: [{ class_id: 1, worker_id: 7, present: 4, absent: 6, late: 0, leave: 1, days: 10 }, { class_id: 1, worker_id: 8, present: 10, absent: 0, late: 0, leave: 0, days: 10 }],
    now: new Date('2026-12-22T00:00:00+08:00'),
  });
  const [ana, ben] = groups[0].students;
  assert.equal(ana.attendance.percent, 40);
  assert.deepEqual(ana.evidence.reasons, ['attendance']);
  assert.equal(ana.attendance.days, 10, '點名覆蓋天數帶入');
  assert.equal(ben.attendance.percent, 100);
  assert.equal(ben.evidence.met, true);
  const exceptions = completionExceptions(groups, { today: '2026-12-22' });
  assert.deepEqual(exceptions.map(student => student.name), ['Ana']);
});

// ---- 點名驗證與日期範圍 ----
test('點名驗證：狀態合法、不可重複、不可空名單', () => {
  assert.deepEqual(validateAttendanceRecords({ records: [{ workerId: 7, status: 'present' }, { workerId: '8', status: 'leave' }] }).records,
    [{ workerId: 7, status: 'present' }, { workerId: 8, status: 'leave' }]);
  assert.ok(validateAttendanceRecords({ records: [] }).error);
  assert.ok(validateAttendanceRecords({ records: [{ workerId: 7, status: 'sick' }] }).error);
  assert.ok(validateAttendanceRecords({ records: [{ workerId: 7, status: 'present' }, { workerId: 7, status: 'absent' }] }).error);
  assert.ok(validateAttendanceRecords({}).error);
});

test('點名日期：限班別期間，考證日可點名、期間外拒絕', () => {
  const range = { startDate: '2026-12-01', endDate: '2026-12-20', examDate: '2026-12-22' };
  assert.equal(attendanceDateInRange({ date: '2026-12-01', ...range }), true);
  assert.equal(attendanceDateInRange({ date: '2026-12-22', ...range }), true);
  assert.equal(attendanceDateInRange({ date: '2026-12-23', ...range }), false);
  assert.equal(attendanceDateInRange({ date: '2026-11-30', ...range }), false);
  assert.equal(attendanceDateInRange({ date: '2026-12-20', startDate: '2026-12-01', endDate: '2026-12-20' }), true);
});

// ---- 結業證書：資格、編號、檔名 ----
test('發證資格：結訓後或已發證批次可發，未結訓不可發', () => {
  assert.equal(certificateEligibility({ endDate: '2026-12-20', today: '2026-12-22' }).ok, true);
  assert.equal(certificateEligibility({ endDate: '2026-12-22', today: '2026-12-22' }).ok, false);
  assert.equal(certificateEligibility({ endDate: '2026-12-31', today: '2026-12-22', batchIssued: true }).ok, true);
  assert.equal(certificateEligibility({ endDate: '', today: '2026-12-22' }).ok, false);
});

test('證書編號格式與 PDF 檔名', () => {
  assert.equal(completionCertificateNo({ centerId: 12, year: 2026, serial: 7 }), 'TC-12-2026-0007');
  assert.equal(completionCertificateNo({ centerId: 0, year: 2026, serial: 7 }), '');
  assert.equal(completionCertificateFileName({ studentName: 'Ana Santos', certificateNo: 'TC-12-2026-0007' }, 'en'),
    'Certificate of Completion-Ana Santos-TC-12-2026-0007.pdf');
});

// ---- 後端與畫面接線（權限、留痕、防重複、三語） ----
test('後端：出席與證書表、中心範圍、學員只看自己、編號唯一約束', async () => {
  const [schema, route, learning, evidenceSql] = await Promise.all([
    read('../src/lib/hr-training-center.js'),
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/app/api/hr/learning/route.js'),
    read('../src/lib/hr-training-evidence.js'),
  ]);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_attendance/);
  assert.match(schema, /UNIQUE\(class_id, worker_id, session_date\)/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_completion_certificates/);
  assert.match(schema, /enrollment_id BIGINT NOT NULL UNIQUE/);
  assert.match(schema, /UNIQUE\(center_id, certificate_no\)/);
  // 中心只能操作自己班別：點名、發證、清除、單日讀取都走 scope 檢查。
  assert.match(route, /resource === 'attendance'\) return await saveAttendance/);
  assert.match(route, /resource === 'completion-certificate'\) return await issueCompletionCertificate/);
  assert.equal((route.match(/scope\(ctx, (cls|row)\.center_id\)/g) || []).length >= 4, true);
  // 發證冪等＋流水號鎖＋批次證號快照＋操作紀錄留痕。
  assert.match(route, /alreadyIssued: true/);
  assert.match(route, /pg_advisory_xact_lock/);
  assert.match(route, /batch_certificate_no/);
  assert.match(route, /resource: 'completion-certificate'/);
  assert.match(route, /resource: 'attendance'/);
  // 學員端只查本人 worker_id。
  assert.match(learning, /params\.get\('attendance'\)/);
  assert.match(learning, /WHERE e\.worker_id=\$1/);
  // 背景證據 SQL 含出席聚合（分母不含請假）。
  assert.match(evidenceSql, /attendance_sessions/);
  assert.match(evidenceSql, /a\.status<>'leave'/);
});

test('畫面：點名面板預設全到、學員端出席率與證書下載、三語文案', async () => {
  const [workspace, worker] = await Promise.all([
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
    read('../src/components/HrWorkerTraining.jsx'),
  ]);
  assert.match(workspace, /attendanceEdits\[Number\(item\.worker_id\)\] \|\| 'present'/);
  assert.match(workspace, /全部出席/);
  assert.match(workspace, /Mark all present/);
  assert.match(workspace, /downloadCompletionCertificatePdf\(certificatePdfData\(cert\), lang\)/);
  assert.match(worker, /learning\?attendance=1/);
  assert.match(worker, /downloadCompletionCertificatePdf\(mine\.certificate, lang\)/);
  assert.match(worker, /Sertipiko ng Pagtatapos|sertipiko ng pagtatapos/);
});

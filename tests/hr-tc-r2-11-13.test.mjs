import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { learningEvidence, completionRisk } from '../src/lib/hr-training-auto-status.js';
import { buildStudentProgress, completionExceptions } from '../src/lib/hr-tc-student-progress.js';
import { certificateEligibility } from '../src/lib/hr-tc-attendance.js';
import { sameCertificationRecords, obtainedSupporters } from '../src/lib/hr-certification-record.js';
import { completionCertificateDisclaimer } from '../src/lib/hr-tc-certificate-pdf-client.js';
import { notifyTcAgencyAlert, agencyAlertShouldSend, queueStageRetreatNotice } from '../src/lib/hr-member-notices.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 第 11 項：證據口徑收緊 ----
test('測驗分母改全部單元：考 1 單元通過不是 100%，覆蓋率並列', () => {
  const one = learningEvidence({ totalUnits: 23, doneUnits: 23, quizTakenUnits: 1, quizPassedUnits: 1 });
  assert.equal(one.quizPassPercent, 4);
  assert.equal(one.quizCoveragePercent, 4);
  assert.deepEqual(one.reasons, ['quiz_pass']);
  const enough = learningEvidence({ totalUnits: 10, doneUnits: 8, quizTakenUnits: 7, quizPassedUnits: 6 });
  assert.equal(enough.met, true);
});

test('出席：進行中新班沒點名警告、已結訓舊班不警告、點名天數帶出', () => {
  const base = { totalUnits: 10, doneUnits: 10, quizTakenUnits: 10, quizPassedUnits: 10 };
  assert.deepEqual(learningEvidence({ ...base, attendanceExpected: true }).reasons, ['attendance_none']);
  assert.equal(learningEvidence({ ...base, attendanceExpected: false }).met, true, '舊班無紀錄相容');
  const withDays = learningEvidence({ ...base, attendanceSessions: 9, attendanceAttended: 9, attendanceDays: 9, attendanceExpected: true });
  assert.equal(withDays.met, true);
  assert.equal(withDays.attendanceDays, 9);
});

test('例外清單：結訓後自動移出；風險期限以考證日為準', () => {
  const mk = (end, exam) => buildStudentProgress({
    classes: [{ id: 1, course_id: 10, name: 'A班', training_start_date: '2026-12-01', training_end_date: end, exam_date: exam }],
    enrollments: [{ id: 1, class_id: 1, worker_id: 7, worker_name: 'Ana' }],
    units: [{ id: 100, course_id: 10 }, { id: 101, course_id: 10 }],
    now: new Date('2026-12-22T02:00:00Z'),
  });
  assert.equal(completionExceptions(mk('2026-12-27', null), { today: '2026-12-22' }).length, 1, '未結訓且證據未達標列例外');
  assert.equal(completionExceptions(mk('2026-12-20', null), { today: '2026-12-22' }).length, 0, '結訓後自動移出');
  const risk = completionRisk({ percent: 50, endDate: '2026-12-24', examDate: '2027-01-05', today: '2026-12-22' });
  assert.equal(risk.basis, 'exam');
  assert.equal(risk.deadline, '2027-01-05');
  assert.equal(risk.daysLeft, 14);
  assert.equal(completionRisk({ percent: 50, endDate: '2026-12-24', today: '2026-12-22' }).basis, 'end');
});

test('放行快照與發證前警告確認接線（警告不硬擋）', async () => {
  const [schema, route, workspace] = await Promise.all([
    read('../src/lib/hr-training-center.js'),
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
  ]);
  assert.match(schema, /evidence_snapshot JSONB/);
  assert.match(route, /evidenceForEnrollment/);
  assert.match(route, /evidence_snapshot=EXCLUDED\.evidence_snapshot/);
  assert.match(route, /code: 'evidence_warning'/);
  assert.match(route, /confirmEvidenceWarning !== true/);
  assert.match(route, /!row\.overridden/, '有放行紀錄不需再確認');
  assert.match(workspace, /error\.code === 'evidence_warning'/);
  assert.match(workspace, /confirmEvidenceWarning/);
  assert.match(workspace, /點名 \$\{stat\.days\} 天/, '出席顯示點名覆蓋天數');
});

// ---- 第 12 項：延誤／撤銷通知仲介 ----
function agencyDeps({ lastSentAt = null } = {}) {
  const pushed = [];
  const registry = new Map();
  const register = rows => { for (const row of rows || []) if (row?.id) registry.set(row.id, row); return rows; };
  const log = [];
  const run = async (sql, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS hr_tc_agency_alert_log/.test(sql)) return [];
    if (/SELECT last_sent_at FROM hr_tc_agency_alert_log/.test(sql)) return lastSentAt ? [{ last_sent_at: lastSentAt }] : [];
    if (/INSERT INTO hr_tc_agency_alert_log/.test(sql)) { log.push(params); return []; }
    if (/FROM hr_workers w WHERE w\.id = ANY/.test(sql)) return [{ id: 7, name: 'Maria', agency_id: 3, employer_id: 9, employer_name: 'Employer' }];
    if (/role='agency' AND agency_id/.test(sql)) return register([{ id: 73, line_user_id: 'L-ph', role: 'agency' }]);
    if (/employer_id=\$1/.test(sql)) return register([{ id: 91, line_user_id: 'L-employer', role: 'employer' }]);
    return [];
  };
  const inbox = { create: async (memberId, kind, payload) => {
    const member = registry.get(memberId) || {};
    pushed.push({ to: member.line_user_id || `member:${memberId}`, text: payload.texts?.zh || '' });
    return pushed.length;
  } };
  const webPush = { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} };
  const mail = async () => {};
  return { deps: { run, inbox, webPush, mail }, pushed, log };
}

test('仲介通知：菲律賓仲介完整版＋雇主摘要，送出後寫節流紀錄', async () => {
  const { deps, pushed, log } = agencyDeps();
  const sent = await notifyTcAgencyAlert({
    kind: 'cert_revoked', ref: 'record:1:revoked:x', workerId: 7,
    className: 'Caregiving NC2', detail: '更正原因：證書無效', cooldownDays: 3650,
  }, deps);
  assert.equal(sent, 2);
  assert.match(pushed.find(item => item.to === 'L-ph').text, /取證已撤銷/);
  assert.match(pushed.find(item => item.to === 'L-ph').text, /證書無效/, '仲介版含原因');
  assert.match(pushed.find(item => item.to === 'L-employer').text, /取證狀態更新/);
  assert.doesNotMatch(pushed.find(item => item.to === 'L-employer').text, /證書無效/, '雇主摘要不含內部細節');
  assert.equal(log.length, 1, '寫入防重複紀錄');
});

test('仲介通知節流：冷卻內不重發、冷卻後可再發', async () => {
  assert.equal(agencyAlertShouldSend(null, new Date(), 7), true);
  assert.equal(agencyAlertShouldSend(new Date(Date.now() - 86400000).toISOString(), new Date(), 7), false);
  assert.equal(agencyAlertShouldSend(new Date(Date.now() - 8 * 86400000).toISOString(), new Date(), 7), true);
  const recent = agencyDeps({ lastSentAt: new Date().toISOString() });
  assert.equal(await notifyTcAgencyAlert(
    { kind: 'high_risk', ref: 'enrollment:1', workerId: 7, cooldownDays: 7 }, recent.deps), 0);
  assert.deepEqual(recent.pushed, []);
});

test('階段退回排程：只處理往回退；接線涵蓋延後／撤銷／高風險', async () => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  try {
    assert.equal(queueStageRetreatNotice({ caseId: 1, fromStage: 'application', toStage: 'medical_training' }), false, 'test 環境不排程');
  } finally { if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv; }
  assert.equal(queueStageRetreatNotice({ caseId: 1, fromStage: 'documents', toStage: 'application' }, { force: true, delays: [1] }), false, '往前不算退回');
  const [route, reminders, stage] = await Promise.all([
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/lib/hr-tc-reminders-store.js'),
    read('../src/lib/hr-case-stage.js'),
  ]);
  assert.match(route, /kind: 'class_delayed'/);
  assert.match(route, /kind: 'cert_revoked'/);
  assert.match(reminders, /highRiskReminders/);
  assert.match(reminders, /kind: 'high_risk'/);
  assert.match(stage, /queueStageRetreatNotice/);
});

// ---- 第 13 項：取證撤銷單一操作 ----
test('同證照來源：還有 N 筆撐著可算出，不同證照不混', () => {
  const record = { id: 1, worker_id: 7, status: 'obtained', certification_name: 'Caregiving NC2', case_certification_name: 'Caregiving NC2', source: 'batch' };
  const records = [record,
    { id: 2, worker_id: 7, status: 'obtained', certification_name: 'Caregiving NC2', case_certification_name: 'Caregiving NC2', source: 'cav_document' },
    { id: 3, worker_id: 7, status: 'assessment', certification_name: '', case_certification_name: 'Caregiving NC2', source: 'case_certification' },
    { id: 4, worker_id: 7, status: 'obtained', certification_name: 'Cookery NC2', case_certification_name: '', source: 'manual' },
    { id: 5, worker_id: 8, status: 'obtained', certification_name: 'Caregiving NC2', case_certification_name: 'Caregiving NC2', source: 'batch' }];
  assert.deepEqual(sameCertificationRecords(records, record).map(row => row.id), [2, 3]);
  assert.deepEqual(obtainedSupporters(records, record).map(row => row.id), [2]);
});

test('結業證書：資格讀個人紀錄、編號只增不減、PDF 標明非 NC2、批次列唯讀', async () => {
  assert.equal(certificateEligibility({ endDate: '2026-12-31', today: '2026-12-22', recordObtained: true }).ok, true);
  assert.equal(certificateEligibility({ endDate: '2026-12-31', today: '2026-12-22', recordObtained: false }).ok, false);
  assert.match(completionCertificateDisclaimer('zh'), /非 TESDA NC2/);
  assert.match(completionCertificateDisclaimer('en'), /not a TESDA NC2/);
  assert.match(completionCertificateDisclaimer('tl'), /Hindi ito TESDA NC2/);
  const [route, workspace, certRecord, pdf] = await Promise.all([
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
    read('../src/lib/hr-certification-record.js'),
    read('../src/lib/hr-tc-certificate-pdf-client.js'),
  ]);
  assert.match(route, /record_obtained/);
  assert.doesNotMatch(route, /AS batch_issued/, '資格不再讀批次舊證據');
  assert.match(route, /MAX\(NULLIF\(regexp_replace\(certificate_no/, '流水取最大號 +1');
  assert.doesNotMatch(route, /COUNT\(\*\)::int \+ 1 AS n FROM hr_tc_completion_certificates/, '不再 COUNT+1 重用同號');
  assert.match(route, /revokeAll === true/, '同證照全部一起退');
  assert.match(route, /supportersRemaining/);
  assert.match(workspace, /還有 \$\{supporters\.length\} 筆來源撐著/);
  assert.match(workspace, /同證照全部一起退/);
  assert.match(workspace, /證書編號（個人紀錄）/, '批次列唯讀顯示個人紀錄編號');
  assert.match(certRecord, /certificate_no <> '' THEN hr_tc_certification_records\.certificate_no/, '個人紀錄編號不被批次同步覆寫');
  assert.match(pdf, /completionCertificateDisclaimer\(lang\)/);
});

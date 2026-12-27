import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  deriveTrainingStatus, learningEvidence, completionRisk, COMPLETION_EVIDENCE_THRESHOLDS,
} from '../src/lib/hr-training-auto-status.js';
import { buildStudentProgress, completionExceptions, strugglingStudents } from '../src/lib/hr-tc-student-progress.js';
import { matchCaseCertificationName } from '../src/lib/hr-requirements.js';
import { projectCertificationRecordsToCases } from '../src/lib/hr-certification-record.js';
import { inheritTrainingOnCaseCreate } from '../src/lib/hr-case-inherit-training.js';
import { applyAutoToCaseSteps } from '../src/lib/hr-worker-progress-auto.js';
import {
  reviewCardIdsForVocabulary, reviewLevelsForExistingCards, assignUnitVocabularyReview,
} from '../src/lib/hr-tc-quiz-review.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 第 7 項：結訓證據只警告不擋、風險排序 ----
test('證據門檻：單元完成率與測驗通過率，未達標列原因；無單元不警告', () => {
  assert.deepEqual(COMPLETION_EVIDENCE_THRESHOLDS, { minUnitPercent: 80, minQuizPassPercent: 60, minAttendancePercent: 80 });
  assert.equal(learningEvidence({ totalUnits: 10, doneUnits: 8, quizTakenUnits: 6, quizPassedUnits: 6 }).met, true, '測驗分母是全部單元：通過 6/10 達標');
  assert.equal(learningEvidence({ totalUnits: 10, doneUnits: 10, quizTakenUnits: 1, quizPassedUnits: 1 }).quizPassPercent, 10, '考 1 單元通過不是 100%');
  assert.deepEqual(learningEvidence({ totalUnits: 10, doneUnits: 10, quizTakenUnits: 1, quizPassedUnits: 1 }).reasons, ['quiz_pass']);
  const low = learningEvidence({ total_units: 10, done_units: 5, quiz_taken_units: 0, quiz_passed_units: 0 });
  assert.equal(low.met, false);
  assert.deepEqual(low.reasons, ['unit_completion', 'quiz_none']);
  assert.deepEqual(learningEvidence({ totalUnits: 10, doneUnits: 10, quizTakenUnits: 4, quizPassedUnits: 1 }).reasons, ['quiz_pass']);
  assert.equal(learningEvidence({ totalUnits: 0 }).met, true);
});

test('推導：證據未達標仍結訓／取證，只標警告；沒給證據維持舊回傳形狀', () => {
  const classes = [{ end: '2026-12-01', issued: false }];
  assert.deepEqual(
    deriveTrainingStatus({ manualStatus: 'in_progress', classes, certificateApproved: false, today: '2026-12-22' }),
    { status: 'completed', auto: true });
  const warned = deriveTrainingStatus({
    manualStatus: 'in_progress', classes, certificateApproved: false, today: '2026-12-22',
    evidence: { totalUnits: 10, doneUnits: 2, quizTakenUnits: 1, quizPassedUnits: 0 },
  });
  assert.equal(warned.status, 'completed');
  assert.equal(warned.evidenceWarning, true);
  const certified = deriveTrainingStatus({
    manualStatus: 'in_progress', classes: [{ end: '2026-12-01', issued: true }], certificateApproved: false, today: '2026-12-22',
    evidence: { totalUnits: 10, doneUnits: 10, quizTakenUnits: 10, quizPassedUnits: 10 },
  });
  assert.equal(certified.status, 'certified');
  assert.equal(certified.evidenceWarning, false);
});

test('風險：剩餘完成率÷剩餘天數排序，已過結訓日最前面', () => {
  const today = '2026-12-22';
  assert.equal(completionRisk({ percent: 100, endDate: '2026-12-25', today }).level, 'done');
  assert.equal(completionRisk({ percent: 50, endDate: '2026-12-20', today }).requiredPerDay, Infinity);
  assert.equal(completionRisk({ percent: 50, endDate: '2026-12-27', today }).requiredPerDay, 10);
  assert.equal(completionRisk({ percent: 50, endDate: '', today }).level, 'unknown');

  const groups = buildStudentProgress({
    classes: [{ id: 1, course_id: 10, name: 'A班', training_end_date: '2026-12-27' }],
    enrollments: [
      { id: 1, class_id: 1, worker_id: 7, worker_name: 'Ana' },
      { id: 2, class_id: 1, worker_id: 8, worker_name: 'Ben' },
    ],
    units: [{ id: 100, course_id: 10 }, { id: 101, course_id: 10 }],
    progress: [{ worker_id: 7, unit_id: 100 }],
    quizzes: [{ worker_id: 7, unit_id: 100, attempts: 1, best_percent: 80, passed: true, last_percent: 80, last_correct: 4, last_total: 5, last_at: '2026-12-20T00:00:00Z' }],
    now: new Date('2026-12-22T02:00:00Z'),
  });
  const exceptions = completionExceptions(groups, { overrides: [2], today });
  assert.equal(exceptions.length, 2);
  assert.equal(exceptions[0].name, 'Ben', '完成率較低、每天要推進較多者排前面');
  assert.equal(exceptions[0].overridden, true);
  assert.equal(exceptions[1].overridden, false);
});

// ---- 第 11 項：最近一次成績、一直考不過、派複習 ----
test('學員進度：最近一次成績不被最佳分蓋掉，一直考不過清單', () => {
  const groups = buildStudentProgress({
    classes: [{ id: 1, course_id: 10, name: 'A班', training_end_date: '2027-01-31' }],
    enrollments: [{ id: 1, class_id: 1, worker_id: 7, worker_name: 'Ana' }],
    units: [{ id: 100, course_id: 10, name: '單元一' }, { id: 101, course_id: 10, name: '單元二' }],
    quizzes: [
      { worker_id: 7, unit_id: 100, attempts: 3, best_percent: 40, passed: false, last_percent: 20, last_correct: 1, last_total: 5, last_at: '2026-12-21T00:00:00Z' },
      { worker_id: 7, unit_id: 101, attempts: 2, best_percent: 100, passed: true, last_percent: 40, last_correct: 2, last_total: 5, last_at: '2026-12-22T00:00:00Z' },
    ],
  });
  const [ana] = groups[0].students;
  assert.equal(ana.quiz.average, 70, '平均仍取最佳分');
  assert.equal(ana.quizLast.percent, 40, '最近一次是不及格的 40%，不被最佳 100% 蓋掉');
  assert.equal(ana.quizLast.passed, false);
  assert.deepEqual(ana.strugglingUnits.map(unit => [unit.unitId, unit.attempts]), [[100, 3]]);
  assert.equal(strugglingStudents(groups)[0].name, 'Ana');
});

test('不及格派複習：單元詞彙對到字卡（詞主鍵不帶等級）、SRS 拉回現在', async () => {
  assert.deepEqual(reviewLevelsForExistingCards(['N1-zh-x', 'A1-zh-y', 'bogus-1']), ['N1', 'A1']);
  assert.deepEqual(reviewLevelsForExistingCards([]), ['A1']);
  const ids = reviewCardIdsForVocabulary('媽 | mā | mother\n不存在的詞 | x | y');
  assert.deepEqual(ids, ['zh-f6d5132c772a']);

  const calls = [];
  const runner = { query: async (sql, params) => {
    calls.push([sql, params]);
    if (sql.startsWith('SELECT card_id')) return { rows: [{ card_id: 'N2-zh-abc' }] };
    return { rows: [] };
  } };
  const assigned = await assignUnitVocabularyReview(runner, 7, { vocabulary: '媽 | mā | mother' });
  assert.equal(assigned, 1);
  const insert = calls.find(([sql]) => sql.includes('INSERT INTO hr_flashcard_progress'));
  assert.deepEqual(insert[1], [7, ['zh-f6d5132c772a']]);
  assert.match(insert[0], /next_review_at=NOW\(\)/);
  assert.equal(await assignUnitVocabularyReview(runner, 7, { vocabulary: '' }), 0);
});

// ---- 第 8 項：批次名單 schema 與 issued 名單感知 ----
test('批次名單：schema 冪等、舊批次無名單視為全班、issued 只推進名單內未標未過者', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /ADD COLUMN IF NOT EXISTS has_roster BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_batch_students/);
  assert.match(schema, /result TEXT NOT NULL DEFAULT 'pending' CHECK \(result IN \('pending','passed','failed'\)\)/);
  assert.match(schema, /certificate_no TEXT NOT NULL DEFAULT ''/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_completion_overrides/);

  const evidence = await read('../src/lib/hr-training-evidence.js');
  assert.match(evidence, /NOT b\.has_roster OR EXISTS\(SELECT 1 FROM hr_tc_batch_students bs/);
  assert.match(evidence, /bs\.result<>'failed'/);
  assert.match(evidence, /learning_evidence/);

  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /validateStudentIds/);
  assert.match(route, /resource === 'batch-student'/);
  assert.match(route, /resource === 'completion-override'/);
  assert.match(route, /notifyTcBatchIssuedToStudents/);
  assert.match(route, /batchStudents, completionOverrides/);

  const notices = await read('../src/lib/hr-member-notices.js');
  assert.match(notices, /export async function notifyTcBatchIssuedToStudents/);
  assert.match(notices, /export async function notifyTcQuizFailedToCenter/);
});

// ---- 第 10 項：證照名稱對照與推進 ----
test('證照對照：NC2／Caregiving 對到 Caregiving NC2，其他職類與對不到不亂推', () => {
  assert.equal(matchCaseCertificationName('Caregiving NC2'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('TESDA NC II'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('CAV／NC2 TESDA'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('看護證照'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('Cookery NC2'), null);
  assert.equal(matchCaseCertificationName('中文 A1'), null);
  assert.equal(matchCaseCertificationName(''), null);
});

// 迴歸：CAREGIVING_KEYWORDS 曾缺 i flag，證照名只有 Caregiving／Caregiver（不含 NC2／CAV）時對不到、不自動推進。
test('證照對照大小寫不敏感：只有 Caregiving／Caregiver 也對到，無關證照不誤配', () => {
  assert.equal(matchCaseCertificationName('Caregiving'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('caregiving'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('CAREGIVING'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('Caregiver'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('caregiver'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('Care Giving'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('nc2'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('NC-2'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('cav'), 'Caregiving NC2');
  assert.equal(matchCaseCertificationName('Welding NC II'), null);
  assert.equal(matchCaseCertificationName('Housekeeping NC2'), null);
  assert.equal(matchCaseCertificationName('First Aid'), null);
});

test('投影唯一路徑：更正撤銷後案件必備證照跟著退，不被舊 advance 推回（第二輪第 2 項）', async () => {
  const updates = [];
  const runner = { query: async (sql, params) => {
    if (sql.includes('FROM hr_tc_certification_records')) return { rows: [
      { status: 'revoked', source: 'batch', case_certification_name: 'Caregiving NC2', issued_date: null },
    ] };
    if (sql.startsWith('SELECT k.id')) return { rows: [{ id: 1, name: 'Caregiving NC2', status: 'obtained' }] };
    updates.push(params);
    return { rows: [] };
  } };
  assert.equal(await projectCertificationRecordsToCases(runner, 7), 1);
  assert.deepEqual(updates.at(-1), [1, 'training'], '撤銷投影回訓練中，而不是停在已取得');
  // advance 已刪除：src 裡不應再有任何呼叫或定義。
  for (const path of ['../src/lib/hr-requirements.js', '../src/lib/hr-training-auto-sync.js',
    '../src/lib/hr-case-inherit-training.js', '../src/app/api/hr/route.js',
    '../src/app/api/hr/training-center/route.js']) {
    assert.doesNotMatch(await read(path), /advanceCaseCertificationsFromTraining/, path);
  }
});

// ---- 第 9 項：建案繼承 ----
test('建案繼承：先取證後建案複製狀態、步驟與班別日期，證據同步個人紀錄後投影必備證照', async () => {
  const calls = [];
  const runner = { query: async (sql, params) => {
    calls.push([sql, params]);
    if (sql.includes('FROM hr_worker_health_training')) return { rows: [{ training_status: 'in_progress' }] };
    if (sql.includes('to_regclass')) return { rows: [{ ready: true, docs_ready: true }] };
    if (sql.includes('SELECT DISTINCT b.id FROM hr_tc_batches')) return { rows: [{ id: 3 }] };
    if (sql.includes('FROM hr_tc_batches b JOIN hr_tc_classes')) return { rows: [{ id: 3, class_id: 5, status: 'issued', has_roster: true, center_id: 2, certificate_issue_date: '2026-12-05', certification_name: 'Caregiving NC2' }] };
    if (sql.includes('FROM hr_tc_batch_students WHERE batch_id')) return { rows: [{ worker_id: 7, result: 'passed', certificate_no: 'NC2-1' }] };
    if (sql.includes('INSERT INTO hr_tc_certification_records')) return { rows: [{ id: 11 }] };
    if (sql.includes('UPDATE hr_tc_certification_records SET status')) return { rows: [] };
    if (sql.trim().startsWith('SELECT EXISTS(SELECT 1 FROM hr_worker_documents')) return { rows: [{ approved: false }] };
    if (sql.includes('SELECT status, source, case_certification_name')) return { rows: [{ status: 'obtained', source: 'batch', case_certification_name: 'Caregiving NC2', issued_date: '2026-12-05' }] };
    if (sql.includes('AS enrolled_classes')) return { rows: [{
      enrolled_classes: [{ class_id: 5, start: '2026-11-01', end: '2026-12-01', certification_name: 'Caregiving NC2', issued: true, submitted: false }],
      certificate_approved: false,
      learning_evidence: { total_units: 10, done_units: 3, quiz_taken_units: 1, quiz_passed_units: 0 },
    }] };
    if (sql.startsWith('SELECT k.id')) return { rows: [{ id: 9, name: 'Caregiving NC2', status: 'not_started' }] };
    if (sql.includes('UPDATE hr_application_steps s SET')) return { rows: [{ step_key: 'passport' }] };
    return { rows: [] };
  } };
  const result = await inheritTrainingOnCaseCreate(runner, { caseId: 42, workerId: 7, today: '2026-12-22' });
  assert.equal(result.trainingStatus, 'certified', '批次 issued 推導取證，證據未達標不擋');
  assert.equal(result.stepsCopied, 1);
  assert.ok(calls.some(([sql, params]) => sql.includes('UPDATE hr_cases SET training_status') && params[1] === 'certified'));
  const trainingStep = calls.find(([sql, params]) => sql.includes('INSERT INTO hr_worker_progress_steps') && params?.[1] === 'training');
  assert.deepEqual([trainingStep[1][2], trainingStep[1][3]], ['2026-11-01', '2026-12-01'], 'training 步驟寫工人層帶班別開始與結訓日');
  assert.ok(calls.some(([sql, params]) => sql.startsWith('UPDATE hr_case_certifications') && params[1] === 'obtained'));
});

test('案件層 training 步驟自動帶班別日期（applyAutoToCaseSteps）', () => {
  const steps = applyAutoToCaseSteps({
    steps: [{ case_id: 1, step_key: 'training', started_on: null, completed_on: null }],
    cases: [{ id: 1, worker_id: 7, created_at: '2026-12-22' }],
    classesByWorker: new Map([[7, [{ start: '2026-11-01', end: '2026-12-01' }]]]),
  });
  assert.equal(steps[0].started_on, '2026-11-01');
  assert.equal(steps[0].completed_on, '2026-12-01');
  assert.equal(steps[0].auto_source, 'training_classes');
});

// ---- 接線：建案兩條路、CAV、測驗不及格 ----
test('接線：建案／錄用繼承、CAV 推進、測驗不及格派複習與通知', async () => {
  const cases = await read('../src/app/api/hr/_post/cases.js');
  assert.match(cases, /inheritTrainingOnCaseCreate\(client, \{ caseId: result\[0\]\.id/);
  const route = await read('../src/app/api/hr/route.js');
  assert.match(route, /inheritTrainingOnCaseCreate\(client,\{caseId,workerId:item\.worker_id\}\)/);
  assert.match(route, /document_name === 'CAV／NC2 TESDA'/);
  assert.match(route, /syncCavCertificationRecord\(client, item\.worker_id, decision === 'approved'\)/);
  assert.match(route, /projectCertificationRecordsToCases\(client, item\.worker_id\)/);
  assert.match(route, /classesByWorker/);
  assert.doesNotMatch(route, /training_evidence_warning/, '前端不消費的證據欄位已移除（第二輪第 6 項）');
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.match(learning, /assignUnitVocabularyReview\(pool, ctx\.workerId, unit\)/);
  assert.match(learning, /notifyTcQuizFailedToCenter/);
  const sync = await read('../src/lib/hr-training-auto-sync.js');
  assert.match(sync, /evidenceWarning/);
  assert.match(sync, /projectCertificationRecordsToCases\(run, workerId\)/);
});

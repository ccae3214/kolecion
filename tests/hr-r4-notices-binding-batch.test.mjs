import assert from 'node:assert/strict';
import test from 'node:test';
import { picklistWorker, workerViewCase, workerViewEmployer } from '../src/lib/hr-payload-whitelist.js';
import { canPickMore, validateOrderEdit } from '../src/lib/hr-order-capacity.js';
import { bindingCandidates, isMemberLanguage, normalizePhone, phonesMatch, validateSelfBind } from '../src/lib/hr-account-binding.js';
import { interviewConflict, postArrivalTasks, stalledPushDue, validateBatchSteps } from '../src/lib/hr-batch-ops.js';
import { canBatchReview } from '../src/lib/hr-document-review-queue.js';
import { EVENT_RECIPIENTS, eventNoticeText, notifyEvent } from '../src/lib/hr-member-notices.js';
import { parseReviewBatch } from '../src/lib/hr-review-batch.js';

// ---------- 第 11 項：payload 白名單 ----------
test('挑選清單白名單：不給電話/email/備註/生日/家庭資料，履歷給技能經驗', () => {
  const row = {
    id: 1, name: 'Maria', nationality: '菲律賓', job_preference: '家庭看護', agency_id: 3, status: 'active',
    phone: '0917', email: 'm@example.invalid', notes: '內部備註', has_photo: true,
    resume_profile: {
      birthDate: '1990-01-01', address: 'Manila', religion: 'Catholic', fatherName: 'X',
      gender: 'female', height: '160', childcareSkills: ['嬰兒照護'], employmentHistory: '3 years',
      healthConditions: 'none', remarks: 'secret',
    },
  };
  const out = picklistWorker(row);
  assert.equal(out.profile_limited, true);
  assert.equal(out.phone, undefined);
  assert.equal(out.email, undefined);
  assert.equal(out.notes, undefined);
  assert.equal(out.resume_profile.birthDate, undefined);
  assert.equal(out.resume_profile.address, undefined);
  assert.equal(out.resume_profile.fatherName, undefined);
  assert.equal(out.resume_profile.healthConditions, undefined);
  assert.equal(out.resume_profile.remarks, undefined);
  assert.equal(out.resume_profile.gender, 'female');
  assert.deepEqual(out.resume_profile.childcareSkills, ['嬰兒照護']);
});

test('工人 payload 白名單：案件內部備註與雇主電話地址不下工人端', () => {
  const caseOut = workerViewCase({ id: 9, case_number: 'C-1', notes: '內部', assigned_member_id: 5, assigned_member_name: '業務', status: 'open' });
  assert.equal(caseOut.notes, undefined);
  assert.equal(caseOut.assigned_member_id, undefined);
  assert.equal(caseOut.case_number, 'C-1');
  const employerOut = workerViewEmployer({ id: 2, name: '雇主', employer_type: 'home_care', agency_id: 4, status: 'active', phone: '02', address: '台北', contact_name: '王', employer_profile: { phone: '02' } });
  assert.deepEqual(Object.keys(employerOut).sort(), ['agency_id', 'employer_profile', 'employer_type', 'id', 'name', 'status']);
  assert.deepEqual(employerOut.employer_profile, {});
});

// ---------- 第 11 項：名額驗證 ----------
test('需求單名額：headcount 不得小於已錄用、額滿不可改回 open（除非加名額）', () => {
  assert.ok(validateOrderEdit({ currentStatus: 'open', nextStatus: 'open', headcount: 1, hiredCount: 2 }));
  assert.equal(validateOrderEdit({ currentStatus: 'open', nextStatus: 'open', headcount: 2, hiredCount: 2 }), null);
  assert.ok(validateOrderEdit({ currentStatus: 'filled', nextStatus: 'open', headcount: 2, hiredCount: 2 }));
  assert.equal(validateOrderEdit({ currentStatus: 'filled', nextStatus: 'open', headcount: 3, hiredCount: 2 }), null);
  assert.ok(validateOrderEdit({ currentStatus: 'cancelled', nextStatus: 'open', headcount: 5, hiredCount: 0 }));
  assert.equal(canPickMore({ status: 'open', headcount: 2, hiredCount: 2 }), false);
  assert.equal(canPickMore({ status: 'open', headcount: 2, hiredCount: 1 }), true);
  assert.equal(canPickMore({ status: 'filled', headcount: 5, hiredCount: 1 }), false);
});

// ---------- 第 8 項：帳號綁定 ----------
test('電話正規化：0917 / +63 917 / 917 視為同一支，不同號不誤判', () => {
  assert.equal(normalizePhone('0917 123 4567'), normalizePhone('+63 917 123 4567'));
  assert.equal(normalizePhone('9171234567'), normalizePhone('09171234567'));
  assert.ok(phonesMatch('0917-123-4567', '+639171234567'));
  assert.equal(phonesMatch('09171234567', '09171234568'), false);
  assert.equal(normalizePhone('123'), '');
});

test('綁定候選：只列未綁定、電話相同排最前且只提示不自動選', () => {
  const workers = [
    { id: 1, name: 'Ana', phone: '09170000001', bound_member_id: 99 },
    { id: 2, name: 'Maria Santos', phone: '09170000002' },
    { id: 3, name: 'Maria Clara', phone: '+63 917 000 0003' },
  ];
  const out = bindingCandidates(workers, { phone: '09170000003', name: 'Maria Santos' });
  assert.deepEqual(out.map(w => w.id), [3, 2]);
  assert.equal(out[0].phoneMatch, true);
  assert.equal(out[1].nameMatch, true);
});

test('自助綁定驗證：不能改既有 email、密碼至少 10 字且需 email', () => {
  assert.ok(validateSelfBind({ email: 'a@example.invalid' }, { email: 'b@example.invalid' }).error);
  assert.ok(validateSelfBind({}, { password: 'short' }).error);
  assert.ok(validateSelfBind({}, { password: 'long-enough-password' }).error, '沒 email 不能只設密碼');
  assert.deepEqual(validateSelfBind({}, { email: ' A@Example.invalid ', password: 'long-enough-password' }),
    { email: 'a@example.invalid', password: 'long-enough-password' });
  assert.equal(isMemberLanguage('tl'), true);
  assert.equal(isMemberLanguage('fr'), false);
});

// ---------- 第 10 項：批次與推進 ----------
test('面試撞期：同一工作者 60 分鐘內另一場已排面試算撞期', () => {
  const existing = [{ candidate_id: 1, worker_id: 7, interview_at: '2026-12-24T10:00:00+08:00' }];
  assert.ok(interviewConflict(existing, { candidateId: 2, workerId: 7, interviewAt: '2026-12-24T10:30:00+08:00' }));
  assert.equal(interviewConflict(existing, { candidateId: 1, workerId: 7, interviewAt: '2026-12-24T10:30:00+08:00' }), null, '自己改期不算');
  assert.equal(interviewConflict(existing, { candidateId: 2, workerId: 8, interviewAt: '2026-12-24T10:30:00+08:00' }), null);
  assert.equal(interviewConflict(existing, { candidateId: 2, workerId: 7, interviewAt: '2026-12-24T12:00:00+08:00' }), null);
});

test('批次步驟驗證與在台待辦、停滯推播門檻', () => {
  assert.ok(validateBatchSteps({ caseIds: [], stepKey: 'oec', completedOn: '2026-12-24' }).error);
  assert.ok(validateBatchSteps({ caseIds: [1], stepKey: 'nope', completedOn: '2026-12-24' }).error);
  assert.ok(validateBatchSteps({ caseIds: [1], stepKey: 'oec' }).error);
  assert.deepEqual(validateBatchSteps({ caseIds: [1, 1, 2], stepKey: 'actual_entry', completedOn: '2026-12-24' }).caseIds, [1, 2]);
  const tasks = postArrivalTasks('2026-12-24');
  assert.equal(tasks.length, 4);
  assert.ok(tasks.every(task => task.dueDate > '2026-12-24'));
  assert.equal(stalledPushDue({ days: 2 }), false);
  assert.equal(stalledPushDue({ days: 3 }), true);
});

test('批次退回資格：待審核即可勾選（核准仍限預檢通過）', () => {
  assert.equal(canBatchReview({ status: 'submitted', latest_submission_id: 5, applicable: true }), true);
  assert.equal(canBatchReview({ status: 'approved', latest_submission_id: 5 }), false);
  assert.equal(canBatchReview({ status: 'submitted', latest_submission_id: null }), false);
  assert.ok(parseReviewBatch({ submissionIds: [1], decision: 'returned' }).error, '退回要原因');
  assert.deepEqual(parseReviewBatch({ submissionIds: [1, 1, 2], decision: 'approved' }).submissionIds, [1, 2]);
});

// ---------- 第 7 項：事件通知對照與節流 ----------
test('狀態變化→收件人對照涵蓋本輪所有事件，三語文案齊全', () => {
  for (const event of ['interview_scheduled', 'interview_rescheduled', 'interview_rejected', 'hired',
    'order_created', 'agency_assigned', 'candidate_designated', 'document_uploaded', 'deposit_recorded',
    'hire_reverted', 'order_cancelled', 'requirement_added', 'case_on_hold', 'case_closed',
    'expected_entry', 'actual_entry']) {
    assert.ok(EVENT_RECIPIENTS[event]?.length, event);
    for (const lang of ['zh', 'en', 'tl']) assert.ok(eventNoticeText(event, lang, { who: 'Maria' }).length > 5, `${event}/${lang}`);
  }
  assert.deepEqual(EVENT_RECIPIENTS.interview_rejected, ['worker', 'ph']);
  assert.deepEqual(EVENT_RECIPIENTS.deposit_recorded, ['employer']);
});

function eventDeps({ logged = [] } = {}) {
  const pushed = [];
  const members = {
    worker: [{ id: 11, line_user_id: 'L-worker', role: 'worker' }],
    employer: [{ id: 12, line_user_id: 'L-employer', role: 'employer' }],
    agency: [{ id: 13, line_user_id: 'L-agency', role: 'agency' }],
    broker: [{ id: 14, line_user_id: 'L-broker', role: 'agency' }],
  };
  const run = async (sql, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS hr_event_notice_log/.test(sql)) return [];
    if (/FROM hr_event_notice_log/.test(sql)) return logged;
    if (/INSERT INTO hr_event_notice_log/.test(sql)) return [];
    if (/worker_id=\$1/.test(sql)) return members.worker;
    if (/employer_id=\$1/.test(sql)) return members.employer;
    if (/WHERE id=\$1 AND role='agency'/.test(sql)) return members.broker;
    if (/role='agency' AND agency_id=\$1/.test(sql)) return members.agency;
    if (/hr_line_member_settings/.test(sql)) return [];
    return [];
  };
  const inbox = { create: async (memberId, kind, payload) => { pushed.push({ memberId, kind, payload }); return pushed.length; } };
  const webPush = { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} };
  return { deps: { run, inbox, webPush, mail: async () => {} }, pushed };
}

test('notifyEvent：依對照送給工人＋菲仲，冷卻期內同 ref 不重送', async () => {
  const { deps, pushed } = eventDeps();
  const sent = await notifyEvent('interview_scheduled',
    { workerId: 7, phAgencyId: 3, ref: 'candidate:1', detail: { who: 'Maria', when: '2026-12-24 10:00' } }, deps);
  assert.equal(sent, 2);
  assert.deepEqual(pushed.map(p => p.memberId).sort(), [11, 13]);

  const cooled = eventDeps({ logged: [
    { member_id: 11, last_sent_at: new Date().toISOString() },
    { member_id: 13, last_sent_at: new Date().toISOString() },
  ] });
  assert.equal(await notifyEvent('interview_scheduled',
    { workerId: 7, phAgencyId: 3, ref: 'candidate:1', detail: {} }, cooled.deps), 0);
  assert.equal(cooled.pushed.length, 0);
});

test('notifyEvent：brokerOnly 只通知指定業務；excludeMemberId 排除操作者', async () => {
  const { deps, pushed } = eventDeps();
  await notifyEvent('order_created',
    { twAgencyId: 4, brokerMemberId: 14, brokerOnly: true, ref: 'order:1', detail: { employer: '雇主' } }, deps);
  assert.deepEqual(pushed.map(p => p.memberId), [14]);

  const second = eventDeps();
  await notifyEvent('document_uploaded',
    { phAgencyId: 3, excludeMemberId: 13, ref: 'worker:7:upload', detail: { who: 'Maria' } }, second.deps);
  assert.equal(second.pushed.length, 0, '菲仲操作者本人被排除、無其他收件人（admin 查詢回空）');
});

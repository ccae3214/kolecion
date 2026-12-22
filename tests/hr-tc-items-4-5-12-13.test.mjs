import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { eligibleWorkersSql, centerScopeSql, missingDocumentsSql, workerInCenterScope, enrollmentWorkerIdsOf } from '../src/lib/hr-tc-eligibility.js';
import { teacherAssignmentCheck, teacherCertReminderPhase, teacherCertExpiryMessage } from '../src/lib/hr-tc-teacher-cert.js';
import {
  notifyTuitionPaid, notifyClassDatesChanged, notifyEnrollmentCancelled,
  notifyBatchIssued, notifyTrainingCompleted, notifyClassStartingSoon,
} from '../src/lib/hr-member-notices.js';
import { sendTcReminders } from '../src/lib/hr-tc-reminders-store.js';
import { TRAINING_CENTER_EN, translateTrainingCenterPattern } from '../src/lib/hr-translations-training.js';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const route = await read('../src/app/api/hr/training-center/route.js');
const hrRoute = await read('../src/app/api/hr/route.js');
const agencyWorkers = await read('../src/app/api/hr/agency-workers/[id]/route.js');
const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
const portal = await read('../src/components/HrMemberPortal.jsx');

// ---- 第 4 項：收費開放中心自己班級＋批次報名 ----
test('批次報名輸入：相容舊 workerId、workerIds 去重、格式錯誤拒絕', () => {
  assert.deepEqual(enrollmentWorkerIdsOf({ workerId: '7' }), { workerIds: [7] });
  assert.deepEqual(enrollmentWorkerIdsOf({ workerIds: [3, '3', 5] }), { workerIds: [3, 5] });
  assert.match(enrollmentWorkerIdsOf({}).error, /請選擇工作者/);
  assert.match(enrollmentWorkerIdsOf({ workerIds: [1, 'x'] }).error, /請選擇工作者/);
  assert.match(enrollmentWorkerIdsOf({ workerIds: [] }).error, /請選擇工作者/);
});

test('收費：訓練中心可記自己班級（驗 center_id 歸屬）、跨中心 403、記操作紀錄、不放寬其他角色', () => {
  assert.doesNotMatch(route, /只有系統管理者可以記錄學費收費/);
  assert.match(route, /scope\(ctx, row\.center_id\); \/\/ 訓練中心只能記錄自己班級的收費，跨中心 403/);
  assert.match(route, /const scope = \(ctx, centerId\) => \{\s*if \(ctx\.self && Number\(centerId\) !== Number\(ctx\.centerId\)\) throw new Refuse\('沒有權限操作其他訓練中心的資料。', 403\);/);
  // 操作紀錄照舊寫入訓練中心操作紀錄
  assert.match(route, /resource: 'enrollment-payment'/);
  // 其他角色仍在 accessContext 被擋
  assert.match(route, /僅系統管理者或訓練中心會員可使用訓練中心工作區。', 403/);
  // 前端收費按鈕不再只給管理者
  assert.doesNotMatch(workspace, /\{!self && <button[^>]*paymentModal/);
  assert.match(workspace, /訓練中心可記錄自己班級的收費/);
});

test('批次報名 API：多選一次送出、名額不足整批拒絕、交易鎖班別、回傳 missingByWorker 且相容舊欄位', () => {
  assert.match(route, /enrollmentWorkerIdsOf\(body\)/);
  assert.match(route, /FROM hr_tc_classes WHERE id=\$1 FOR UPDATE/);
  assert.match(route, /used\.n \+ fresh\.length > cls\.capacity/);
  assert.match(route, /整批未報名。`, 409/);
  assert.match(route, /missingByWorker/);
  assert.match(route, /missingDocuments: missingByWorker\[0\]\?\.missingDocuments \|\| \[\]/);
  // 前端 checkbox 多選
  assert.match(workspace, /type="checkbox" name=\{field\.name\}/);
  assert.match(workspace, /workerIds: values\.workerIds/);
});

// ---- 第 13 項：資格單一化 ----
test('報名名單與訓練安排名單同一套資格與中心範圍，缺文件只顯示待補、不擋報名', () => {
  const sql = eligibleWorkersSql('$1');
  assert.match(sql, /FROM hr_workers w/);
  assert.doesNotMatch(sql.slice(sql.indexOf('FROM hr_workers w')), /entry_gate/, '資格不以文件擋人（entry_gate 只用於 documents_ready 顯示）');
  assert.match(sql, /missing_documents/);
  assert.match(sql, /scope_cl\.center_id<>\$1/);
  assert.match(sql, /training_end_date >= CURRENT_DATE/);
  // 兩邊都用同一支 centerScopeSql / missingDocumentsSql
  assert.match(route, /query\(eligibleWorkersSql\('\$1'\), \[center\.id\]\)/);
  assert.match(hrRoute, /centerScopeSql\('\$1', 'w\.id'\)/);
  assert.match(hrRoute, /missingDocumentsSql\('w\.id'\)} AS missing_documents/);
  assert.doesNotMatch(hrRoute, /COALESCE\(h\.training_status,'not_scheduled'\)<>'not_scheduled' OR NOT/, '名單不再用舊的初審資格');
  // 跨中心不可改：agency-workers 訓練狀態更新驗中心範圍
  assert.match(agencyWorkers, /centerScopeSql\('\$2', 'w\.id'\)/);
  assert.match(agencyWorkers, /正在其他訓練中心的班別受訓，不可更新他的訓練安排。', 403|正在其他訓練中心的班別受訓，不可更新他的訓練安排。' \}, \{ status: 403 \}\)/);
  assert.match(missingDocumentsSql('w.id'), /required AND d\.applicable AND d\.status<>'approved'/);
  assert.match(centerScopeSql('$1'), /hr_tc_enrollments scope_en/);
});

test('中心範圍純函式：未報名／本中心／他中心已結訓可見，他中心受訓中不可見', () => {
  const today = '2026-12-22';
  assert.equal(workerInCenterScope({ centerId: 1, enrollments: [], today }), true);
  assert.equal(workerInCenterScope({ centerId: 1, enrollments: [{ centerId: 1, endDate: '2027-01-01' }], today }), true);
  assert.equal(workerInCenterScope({ centerId: 1, enrollments: [{ centerId: 2, endDate: '2026-12-01' }], today }), true, '他中心已結訓');
  assert.equal(workerInCenterScope({ centerId: 1, enrollments: [{ centerId: 2, endDate: '2027-01-01' }], today }), false, '他中心受訓中');
});

test('名單可直接勾選批次報名進班；缺文件持續顯示待補清單', () => {
  assert.match(portal, /批次報名（已選/);
  assert.match(portal, /workerIds: selected/);
  assert.match(portal, /待補：\$\{worker\.missing_documents\.join/);
  assert.match(workspace, /待補文件清單/);
  assert.match(workspace, /item\.missing_documents\?\.length > 0/);
});

// ---- 第 5 項：老師證照到期推播＋擋排課 ----
test('排課資格：過期／停用／未持有擋下，有效或訓練中到期可排', () => {
  const teacher = { name: 'Ana', active: true };
  const cert = { name: 'Caregiving NC2', active: true };
  const base = { teacher, certification: cert, classStart: '2027-01-10', today: '2026-12-22' };
  assert.equal(teacherAssignmentCheck({ ...base, holding: { expires_date: '2027-06-01' } }).ok, true);
  assert.equal(teacherAssignmentCheck({ ...base, holding: { expires_date: null } }).ok, true, '無期限');
  assert.match(teacherAssignmentCheck({ ...base, holding: { expires_date: '2026-12-01' } }).reason, /已於 2026-12-01 過期，不可指定授課/);
  assert.match(teacherAssignmentCheck({ ...base, holding: { expires_date: '2027-01-01' } }).reason, /過期/, '開課日前過期也擋');
  assert.equal(teacherAssignmentCheck({ ...base, holding: { expires_date: '2027-02-01' } }).ok, true, '訓練中到期不擋（可換證）');
  assert.match(teacherAssignmentCheck({ ...base, teacher: { name: 'Ana', active: false }, holding: {} }).reason, /已停用，不可指定授課/);
  assert.match(teacherAssignmentCheck({ ...base, certification: { name: 'Caregiving NC2', active: false }, holding: {} }).reason, /證照已停用，不可指定授課/);
  assert.match(teacherAssignmentCheck({ ...base, holding: null }).reason, /尚未持有/);
  // 後端與前端都驗
  assert.match(route, /teacherAssignmentCheck\(\{ teacher, certification, holding, classStart: start, today: taipeiToday\(\) \}\)/);
  assert.match(workspace, /teacherCheckFor\(teacher, course, values\.trainingStartDate\)/);
});

test('老師證照到期階段與三語訊息', () => {
  assert.equal(teacherCertReminderPhase('2027-03-01', '2026-12-22'), null);
  assert.equal(teacherCertReminderPhase('2027-01-15', '2026-12-22'), '30');
  assert.equal(teacherCertReminderPhase('2026-12-25', '2026-12-22'), '7');
  assert.equal(teacherCertReminderPhase('2026-12-01', '2026-12-22'), 'overdue');
  for (const lang of ['zh', 'en', 'tl']) {
    assert.match(teacherCertExpiryMessage(lang, { teacherName: 'Ana', certificationName: 'NC2', expiresDate: '2027-01-15', daysLeft: 24 }), /Ana/);
  }
});

// ---- 第 12 項：通知補齊 ----
function noticeDeps(handlers) {
  const pushed = [];
  const registry = new Map();
  const run = async (sql, params = []) => {
    for (const [pattern, reply] of handlers) {
      if (pattern.test(sql)) {
        const rows = typeof reply === 'function' ? reply(params) : reply;
        for (const row of rows || []) if (row?.id) registry.set(row.id, row);
        return rows;
      }
    }
    return [];
  };
  const deps = {
    run,
    inbox: { create: async (memberId, kind, payload) => { pushed.push({ memberId, role: registry.get(memberId)?.role, texts: payload.texts }); return 1; } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async () => {},
  };
  return { deps, pushed };
}
const workerAndCenter = [
  [/worker_id = ANY/, [{ id: 71, role: 'worker', email: 'w@example.invalid', worker_id: 7 }]],
  [/role='training_center'/, [{ id: 81, role: 'training_center', email: 'c@example.invalid' }]],
];

test('繳費開通／取消報名／結訓通知：學員與中心各一則、三語齊全', async () => {
  for (const [fn, args, zh] of [
    [notifyTuitionPaid, { workerId: 7, workerName: 'Maria', centerId: 1, className: 'A1', amount: 'PHP 20000' }, /學費已收到，課程已開通/],
    [notifyEnrollmentCancelled, { workerId: 7, workerName: 'Maria', centerId: 1, className: 'A1' }, /報名已取消/],
    [notifyTrainingCompleted, { workerId: 7, workerName: 'Maria', centerIds: [1], className: 'A1' }, /恭喜結訓/],
  ]) {
    const { deps, pushed } = noticeDeps(workerAndCenter);
    assert.equal(await fn(args, deps), 2);
    assert.match(pushed.find(item => item.role === 'worker').texts.zh, zh);
    assert.ok(pushed.every(item => item.texts.zh && item.texts.en && item.texts.tl), '三語');
  }
  // 觸發點防重複：只在狀態轉變時呼叫
  assert.match(route, /if \(paid && row\.payment_status !== 'paid'\)/);
  assert.match(route, /notifyEnrollmentCancelled/);
});

test('改班別日期／批次發證／開課前提醒：通知該班學員與中心', async () => {
  const classHandlers = [
    [/FROM hr_tc_classes WHERE id=\$1/, [{ id: 3, center_id: 1, name: 'A1', start_on: '2026/12/25' }]],
    [/FROM hr_tc_enrollments e WHERE e\.class_id=\$1/, [{ worker_id: 7, payment_status: 'unpaid', consent_signed: false }, { worker_id: 8, payment_status: 'paid', consent_signed: true }]],
    [/FROM hr_tc_enrollments WHERE class_id=\$1/, [{ worker_id: 7 }, { worker_id: 8 }]],
    ...workerAndCenter,
  ];
  const dates = noticeDeps(classHandlers);
  assert.equal(await notifyClassDatesChanged({ classId: 3, changes: [{ field: 'training_start_date', from: '2026-12-20', to: '2026-12-25' }] }, dates.deps), 2);
  assert.match(dates.pushed[0].texts.zh, /班別日期已變更[\s\S]*開課日：2026-12-20 → 2026-12-25/);
  assert.equal(await notifyClassDatesChanged({ classId: 3, changes: [] }, dates.deps), 0, '日期沒改不發');

  const batch = noticeDeps([
    [/FROM hr_tc_batches b/, [{ batch_no: 'B1', class_id: 3, center_id: 1, class_name: 'A1' }]],
    [/FROM hr_tc_enrollments WHERE class_id=\$1/, [{ worker_id: 7 }]],
    ...workerAndCenter,
  ]);
  assert.equal(await notifyBatchIssued({ batchId: 9 }, batch.deps), 1, '學員由名單版通知，這裡只通知中心彙總，避免重複');
  assert.match(batch.pushed[0].texts.zh, /證照批次已發證/);
  assert.match(route, /existing\.status !== 'issued' && updated\.status === 'issued'/, '轉為已發證才通知');

  const soon = noticeDeps(classHandlers);
  assert.equal(await notifyClassStartingSoon({ classId: 3, days: 3 }, soon.deps), 2);
  assert.match(soon.pushed.find(item => item.role === 'worker').texts.zh, /即將開課[\s\S]*3 天後/);
  assert.match(soon.pushed.find(item => item.role === 'worker').texts.zh, /還沒完成繳費[\s\S]*還沒簽署/, '個人 CTA 依繳費與同意書狀態');
  assert.match(soon.pushed.find(item => item.role === 'training_center').texts.zh, /目前報名 2 位學員/);
});

// 定時提醒：老師證照到期、開課前 3/1 天、結訓推導，claim 防重複
function reminderRun({ holdings = [], classes = [], completed = [] }) {
  const claims = new Set();
  const run = async (sql, params = []) => {
    if (/INSERT INTO hr_tc_reminder_log/.test(sql)) {
      const key = params.join('|');
      if (claims.has(key)) return [];
      claims.add(key);
      return [{ kind: params[0] }];
    }
    if (/DELETE FROM hr_tc_reminder_log/.test(sql)) { claims.delete(params.join('|')); return []; }
    if (/FROM hr_tc_teacher_certifications/.test(sql)) return holdings;
    if (/training_start_date = ANY/.test(sql)) return classes;
    if (/GROUP BY w\.id/.test(sql)) return completed;
    if (/FROM hr_tc_classes WHERE id=\$1/.test(sql)) return [{ id: params[0], center_id: 1, name: 'A1', start_on: '2026/12/25' }];
    if (/FROM hr_tc_enrollments e WHERE e\.class_id=\$1/.test(sql)) return [{ worker_id: 7, payment_status: 'paid', consent_signed: true }];
    if (/FROM hr_tc_enrollments WHERE class_id=\$1/.test(sql)) return [{ worker_id: 7 }];
    if (/worker_id = ANY/.test(sql)) return [{ id: 71, role: 'worker', email: 'w@example.invalid' }];
    if (/role='training_center'/.test(sql)) return [{ id: 81, role: 'training_center', email: 'c@example.invalid' }];
    return [];
  };
  const pushed = [];
  const deps = {
    run, today: '2026-12-22', ignoreWindow: true,
    inbox: { create: async (memberId, kind, payload) => { pushed.push({ memberId, texts: payload.texts }); return 1; } },
    webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} },
    mail: async () => {},
  };
  return { deps, pushed };
}

test('定時提醒：老師證照到期推播中心、開課前 3 天提醒學員與中心、結訓推導通知；第二次不重發', async () => {
  const { deps, pushed } = reminderRun({
    holdings: [{ id: 5, expires_on: '2027-01-15', teacher_name: 'Ana', center_id: 1, certification_name: 'NC2' }],
    classes: [{ id: 3, start_on: '2026-12-25' }],
    completed: [{
      worker_id: 7, worker_name: 'Maria', certificate_approved: false, last_end_on: '2026-12-20',
      classes: [{ end: '2026-12-20', issued: false, center_id: 1, class_name: 'A1' }],
    }],
  });
  const first = await sendTcReminders(deps);
  assert.equal(first.sent, 1 + 2 + 2, '老師證照→中心；開課前→學員+中心；結訓→學員+中心');
  assert.ok(pushed.some(item => /老師證照即將到期/.test(item.texts.zh)));
  assert.ok(pushed.some(item => /即將開課/.test(item.texts.zh)));
  assert.ok(pushed.some(item => /恭喜結訓/.test(item.texts.zh)));
  assert.deepEqual(await sendTcReminders(deps), { sent: 0 }, 'claim 防重複');
});

test('定時提醒：已取證者不發結訓通知（由批次發證通知）；時間窗外不發', async () => {
  const { deps } = reminderRun({
    completed: [{
      worker_id: 7, worker_name: 'Maria', certificate_approved: false, last_end_on: '2026-12-20',
      classes: [{ end: '2026-12-20', issued: true, center_id: 1, class_name: 'A1' }],
    }],
  });
  assert.deepEqual(await sendTcReminders(deps), { sent: 0 });
  const night = reminderRun({});
  assert.equal((await sendTcReminders({ ...night.deps, ignoreWindow: false, today: undefined, now: new Date('2026-12-22T16:00:00Z') })).skipped, 'outside_window');
});

// 三語同步
test('新增文案有英文翻譯與菲律賓語字典', () => {
  for (const text of ['工作者（可多選）', '待補文件清單', '報名到班別', '目前沒有可安排訓練的工作者。']) {
    assert.ok(TRAINING_CENTER_EN[text], `missing EN: ${text}`);
    assert.ok(TL_DICTIONARY[TRAINING_CENTER_EN[text]], `missing TL: ${text}`);
  }
  assert.equal(translateTrainingCenterPattern('批次報名（已選 3 位）'), 'Batch enroll (3 selected)');
  assert.match(translateTrainingCenterPattern('這個班別名額不足（剩 1 個名額，本次報名 3 位），整批未報名。'), /Not enough seats/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildStudentProgress } from '../src/lib/hr-tc-student-progress.js';
import { tuitionDueText } from '../src/lib/hr-tc-payment.js';
import { nudgeNoticeText, notifyTcNudge, NUDGE_KINDS } from '../src/lib/hr-tc-nudge.js';
import { tcAuditSummaryEn, TC_AUDIT_ACTIONS, TC_AUDIT_TYPE_ZH, TC_AUDIT_TYPE_EN } from '../src/lib/hr-tc-audit-shared.js';
import { TRAINING_CENTER_EN } from '../src/lib/hr-translations-training.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const NOW = new Date('2026-12-22T04:00:00Z'); // 台北 2026-12-22 中午

// 一個班別一位學員，久沒學習（從未開始）；用繳費狀態與開課日切換分桶。
function bucketOf({ payment_status, training_start_date, lastActivity = null }) {
  const [group] = buildStudentProgress({
    classes: [{ id: 1, course_id: 9, training_start_date }],
    enrollments: [{ id: 1, class_id: 1, worker_id: 5, worker_name: 'Maria', payment_status }],
    units: [{ id: 1, course_id: 9 }, { id: 2, course_id: 9 }],
    progress: lastActivity ? [{ worker_id: 5, unit_id: 1, completed_at: lastActivity }] : [],
    quizzes: [], flashcards: [], activity: [], now: NOW,
  });
  return group.students[0];
}

test('落後判定排除未繳費與未開班者，分開列（不催錯對象）', () => {
  const lagging = bucketOf({ payment_status: 'paid', training_start_date: '2026-12-01' });
  assert.equal(lagging.laggingBucket, 'lagging');
  assert.equal(lagging.lagging, true);

  const unpaid = bucketOf({ payment_status: 'unpaid', training_start_date: '2026-12-01' });
  assert.equal(unpaid.laggingBucket, 'unpaid');
  assert.equal(unpaid.lagging, false, '未繳費還進不了學習頁，不算落後');

  const notStarted = bucketOf({ payment_status: 'paid', training_start_date: '2027-01-09' });
  assert.equal(notStarted.laggingBucket, 'class_not_started');
  assert.equal(notStarted.lagging, false, '未開班不算落後');

  const both = bucketOf({ payment_status: 'unpaid', training_start_date: '2027-01-09' });
  assert.equal(both.laggingBucket, 'unpaid', '未繳費又未開班：歸未繳費（開課前要先繳費）');

  const recent = bucketOf({ payment_status: 'unpaid', training_start_date: '2026-12-01', lastActivity: '2026-12-21T04:00:00Z' });
  assert.equal(recent.laggingBucket, null, '最近有學習就不進任何催促名單');
});

test('催繳文案三語：有金額與期限才顯示，沒有費用不編造金額', () => {
  const row = { class_name: 'A1-1', course_name: '中文 A1', center_name: '克雷迅訓練中心', fee: 35000, currency: 'PHP', training_start_date: '2027-01-09' };
  const zh = nudgeNoticeText('tuition', row, 'zh', '2026-12-22');
  assert.match(zh, /學費繳費提醒/);
  assert.match(zh, /應繳金額：₱35,000/);
  assert.match(zh, /請於開課日 2027-01-09 前繳費/);
  const en = nudgeNoticeText('tuition', row, 'en', '2026-12-22');
  assert.match(en, /Amount due: ₱35,000/);
  assert.match(en, /before the class starts on 2027-01-09/);
  const tl = nudgeNoticeText('tuition', row, 'tl', '2026-12-22');
  assert.match(tl, /Halagang babayaran: ₱35,000/);
  assert.match(tl, /bago magsimula ang klase sa 2027-01-09/);

  const noFee = nudgeNoticeText('tuition', { ...row, fee: null }, 'zh', '2026-12-22');
  assert.ok(!noFee.includes('應繳金額'), '課程沒設定費用就不顯示金額');
  assert.match(noFee, /2027-01-09/);

  const started = tuitionDueText({ fee: 100, currency: 'TWD', startDate: '2026-12-01', today: '2026-12-22' }, 'zh');
  assert.equal(started.amountText, 'NT$100');
  assert.match(started.deadlineText, /已於 2026-12-01 開課，請儘快繳費/);
  assert.deepEqual(tuitionDueText({ fee: null, startDate: '', today: '2026-12-22' }, 'en'), { amountText: '', deadlineText: '' });
});

test('落後提醒文案三語', () => {
  const row = { class_name: 'A1-1', course_name: '中文 A1', center_name: '克雷迅訓練中心' };
  assert.match(nudgeNoticeText('lagging', row, 'zh', '2026-12-22'), /學習提醒/);
  assert.match(nudgeNoticeText('lagging', row, 'en', '2026-12-22'), /Study reminder/);
  assert.match(nudgeNoticeText('lagging', row, 'tl', '2026-12-22'), /Paalala sa pag-aaral/);
  assert.deepEqual(NUDGE_KINDS, ['lagging', 'tuition', 'consent', 'documents']);
});

test('推播催促：查學員本人帳號後走收件匣＋網頁推播；沒有帳號回傳 0', async () => {
  const calls = [];
  const sent = await notifyTcNudge(
    { kind: 'tuition', workerId: 5, row: { class_name: 'A1-1', fee: 35000, currency: 'PHP', training_start_date: '2027-01-09' }, today: '2026-12-22' },
    {
      run: async (sql, params) => { calls.push(['run', sql, params]); return [{ id: 9, role: 'worker', email: 'maria@example.com' }]; },
      notify: async (recipients, build, options) => { calls.push(['notify', recipients, build('en'), options]); return recipients.length; },
    });
  assert.equal(sent, 1);
  assert.match(calls[0][1], /FROM hr_members WHERE worker_id=\$1 AND active=TRUE/);
  assert.deepEqual(calls[0][2], [5]);
  assert.match(calls[1][2], /Amount due: ₱35,000/);
  assert.equal(calls[1][3].tag, 'hr-tc-tuition-nudge');

  const none = await notifyTcNudge({ kind: 'lagging', workerId: 5, row: {}, today: '2026-12-22' },
    { run: async () => [], notify: async () => { throw new Error('不該呼叫'); } });
  assert.equal(none, 0);
});

test('API 與資料表：催促紀錄表、催錯對象防呆、中心範圍、次數回傳', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_tc_nudges/);
  assert.match(schema, /CHECK \(kind IN \('lagging','tuition','consent','documents'\)\)/);
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /if \(resource === 'nudge'\) return await nudgeStudent\(ctx, body\);/);
  assert.match(route, /scope\(ctx, row\.center_id\)/, '訓練中心只能催自己中心的學員');
  assert.match(route, /kind === 'tuition' && isPaid\(row\)/, '已繳費不能催繳');
  assert.match(route, /kind === 'lagging' && !isPaid\(row\)/, '未繳費不能催學習');
  assert.match(route, /training_start_date > today/, '未開班不能催學習');
  assert.match(route, /INSERT INTO hr_tc_nudges/);
  assert.match(route, /lagging_nudge_count/);
  assert.match(route, /tuition_last_at/);
  assert.match(route, /worker_member_id/);
});

test('操作紀錄：催促有中英文類型與英文敘述', () => {
  assert.ok(TC_AUDIT_ACTIONS.includes('nudge'));
  assert.equal(TC_AUDIT_TYPE_ZH['enrollment-nudge'], '學員催促');
  assert.equal(TC_AUDIT_TYPE_EN['enrollment-nudge'], 'Student reminder');
  const row = { actor_name: 'Admin', actor_kind: 'system_admin', action: 'nudge', target_type: 'enrollment-nudge', target_name: 'Maria', detail: 'tuition' };
  assert.equal(tcAuditSummaryEn(row), 'Admin (system administrator) sent a tuition payment reminder to worker "Maria"');
});

test('畫面接線：落後動作、未繳篩選與應收總額、一鍵催繳、聊天跳轉', async () => {
  const ui = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  // 第二輪第 8 項：今天頁改去重待辦（每人一列多標籤），落後／未繳／未開班三面板收斂掉。
  assert.match(ui, /buildTodayTodos\(todoRows\)/, '今天頁去重待辦');
  assert.ok(!ui.includes('未開班學員'), '未開班面板已移除（不用催）');
  assert.match(ui, /nudgeOne\(tag\.enrollmentId, 'lagging', person\.name\)/, '待辦列一鍵推播落後');
  assert.match(ui, /nudgeMeta\(item, 'tuition'\)/, '學員列顯示已催次數／上次催促');
  assert.match(ui, /openStudentChat/, '跳聊天室');
  assert.match(ui, /hr:admin-open-chat-room/, '管理員代入也要能跳聊天');
  assert.match(ui, /onlyUnpaid/, '學員頁未繳篩選');
  assert.match(ui, /應收總額/, '應收總額');
  assert.match(ui, /nudgeAllUnpaid/, '一鍵催繳全部未繳');
  assert.match(ui, /nudgeOne\(item\.id, 'tuition', item\.worker_name\)/, '學員列一鍵催繳');
  assert.ok(!ui.includes('onlyLagging'), '今天頁重複的「只看落後」已收斂掉');
  assert.ok(!ui.includes('需先通過初步文件審核（LCR Form 1-A'), '報名空名單舊文案已刪');
  const management = await read('../src/components/HrManagement.jsx');
  assert.match(management, /hr:admin-open-chat-room/);
  for (const text of ['未繳費學員', '未開班學員', '催促紀錄', '開課日',
    '這位學員已繳費，不需要催繳。', '這位學員尚未繳費，請改用催繳，不要催學習。', '這個班別尚未開班，不需要催學習。']) {
    assert.ok(TRAINING_CENTER_EN[text], `missing English translation: ${text}`);
  }
});

test('學員端未繳費提示：顯示金額與期限（有資料才顯示）', async () => {
  const workerUi = await read('../src/components/HrWorkerTraining.jsx');
  assert.match(workerUi, /tuitionDueText\(/);
  assert.match(workerUi, /course\.course_fee/);
  assert.match(workerUi, /應繳金額/);
  assert.match(workerUi, /Amount due/);
  assert.match(workerUi, /Halagang babayaran/);
  const api = await read('../src/lib/hr-worker-training-courses.js');
  assert.match(api, /co\.fee AS course_fee, co\.currency AS course_currency/);
});

test('刪減：模擬考分頁、dataset 文案、死邏輯都已移除，一次性對照表保留', async () => {
  const tutor = await read('../src/components/HrMandarinTutor.jsx');
  assert.ok(!tutor.includes('"mock"'), '模擬考分頁已刪');
  assert.ok(!tutor.includes('模擬考'));
  assert.ok(!tutor.includes('a1Note'), 'dataset 說明文案已刪');
  assert.ok(!tutor.includes('content/mandarin-a1'), '不把內部資料路徑秀給學員');
  const tutorLib = await read('../src/lib/mandarin-tutor.js');
  assert.ok(!tutorLib.includes('buildMockExam'));
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(!portal.includes('TRAINING_NEXT'));
  // 一次性課程內容對照表未確認正式 DB 是否跑過，不要刪。
  const refresh = await read('../src/lib/hr-tc-course-content-refresh.js');
  assert.ok(refresh.length > 0);
});

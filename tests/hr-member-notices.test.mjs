import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notifyAfterDocumentReview, notifyStageMilestone, queueStageMilestoneNotice,
  notifyAccountStatusChange, notifyApplicationRejected, notifyWorkerInterview, notifyWorkerEnrolled, diagnoseWorkerNoticeFailure,
} from '../src/lib/hr-member-notices.js';
import { documentDisplayName } from '../src/lib/hr-line-document-names.js';

// 假的 run（依 SQL 內容回傳資料列）與通知管道（收件匣／網頁推播／email，記錄送出的訊息）。
// pushed 以收件人的 LINE id（或 email）為 key，文字依語言偏好或角色預設從收件匣三語文案挑。
function fakeDeps(handlers, { languages = {}, failInboxFor = null, memberRole = 'worker' } = {}) {
  const pushed = [];
  const queries = [];
  const registry = new Map(); // memberId -> {line_user_id, role, email}
  const register = rows => { for (const row of rows || []) if (row && row.id) registry.set(row.id, row); return rows; };
  const run = async (sql, params = []) => {
    queries.push({ sql, params });
    if (/hr_line_member_settings/.test(sql)) return languages[params[0]] ? [{ preferred_language: languages[params[0]] }] : [];
    // 帳號狀態／申請未通過：用 LINE id 查會員
    if (/line_user_id=\$1/.test(sql) && !handlers.some(([pattern]) => pattern.test(sql))) {
      const row = { id: 900, line_user_id: params[0], role: memberRole, email: null };
      register([row]); return [row];
    }
    for (const [pattern, reply] of handlers) if (pattern.test(sql)) return register(typeof reply === 'function' ? reply(params) : reply);
    return [];
  };
  const inbox = { create: async (memberId, kind, payload) => {
    const member = registry.get(memberId) || {};
    if (member.line_user_id === failInboxFor) throw new Error('inbox failed');
    const language = languages[member.line_user_id] || (member.role === 'worker' ? 'en' : 'zh');
    const texts = payload.texts || {};
    pushed.push({ to: member.line_user_id || `member:${memberId}`, text: texts[language] || texts.zh || texts.en || '', kind, payload });
    return pushed.length;
  } };
  const webPush = { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} };
  const mails = [];
  const mail = async (to, text) => { mails.push({ to, text, kind: 'email' }); };
  return { deps: { run, inbox, webPush, mail }, pushed, mails, queries };
}
const textTo = (pushed, to) => pushed.find(item => item.to === to)?.text;

// 洪水保護用的是模組層級的計數，先跑這個測試（假時鐘從 0 開始），之後的測試用真實時間就不會被擋。
test('里程碑排程：只處理往前進到里程碑；短時間太多就延後不丟棄；資料庫還沒更新會延後重試', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const errors = t.mock.method(console, 'error', () => {});
  const previousEnv = process.env.NODE_ENV;
  t.after(() => { if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv; });
  process.env.NODE_ENV = 'test'; // node --test 不會自動設定
  assert.equal(queueStageMilestoneNotice({ caseId: 1, fromStage: 'documents', toStage: 'application' }), false, 'NODE_ENV=test 時預設不排程');
  const opts = { force: true, delays: [10, 20], deps: { run: async () => [], push: async () => {} } };
  assert.equal(queueStageMilestoneNotice({ caseId: 1, fromStage: 'documents', toStage: 'medical_training' }, opts), false, '不是里程碑');
  assert.equal(queueStageMilestoneNotice({ caseId: 1, fromStage: 'arrangement', toStage: 'application' }, opts), false, '往回走');
  assert.equal(queueStageMilestoneNotice({ caseId: 1, fromStage: 'unknown', toStage: 'application' }, opts), false);
  // 洪水保護改延後不丟棄（第四輪第 7 項）：超過上限的排程延到下一分鐘，全部接受。
  const accepted = Array.from({ length: 22 }, (_, i) => queueStageMilestoneNotice({ caseId: i, fromStage: 'intake', toStage: 'completed' }, opts));
  assert.equal(accepted.filter(Boolean).length, 22);
  assert.equal(errors.mock.calls.filter(call => call.arguments[0] === 'hr_stage_notice_flood_guard_deferred').length, 2);
  t.mock.timers.tick(61_000);
  assert.equal(queueStageMilestoneNotice({ caseId: 99, fromStage: 'intake', toStage: 'completed' }, opts), true, '超過一分鐘就恢復');
  t.mock.timers.reset();
});

test('里程碑排程：階段還沒更新（回傳 null）會依 delays 重試，錯誤只記錄不丟出', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  let attempts = 0;
  const pending = { run: async sql => { if (/FROM hr_cases/.test(sql)) { attempts++; return [{ stage: 'documents' }]; } return []; }, push: async () => {} };
  assert.equal(queueStageMilestoneNotice({ caseId: 5, fromStage: 'documents', toStage: 'application' }, { force: true, delays: [1, 1], deps: pending }), true);
  const broken = { run: async () => { throw new Error('db down'); } };
  queueStageMilestoneNotice({ caseId: 6, fromStage: 'documents', toStage: 'arrangement' }, { force: true, delays: [1], deps: broken });
  for (let i = 0; i < 100 && attempts < 2; i++) await new Promise(resolve => setTimeout(resolve, 20));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(attempts, 2, '第一次不是目標階段，再試一次');
  assert.ok(errors.mock.calls.some(call => call.arguments[0] === 'hr_stage_notice_failed'));
});

const WORKER = { id: 7, name: 'Maria', agency_id: 3 };
const reviewHandlers = (docs, extra = []) => [
  [/FROM hr_workers WHERE id/, [WORKER]],
  [/FROM hr_worker_documents/, docs],
  [/WHERE worker_id=\$1/, [{ id: 71, line_user_id: 'L-worker', role: 'worker', email: 'w@example.invalid' }]],
  [/FROM hr_document_submissions/, [{ submitted_by: 'staff@example.invalid' }]],
  [/lower\(email\)=lower\(\$1\)/, [{ id: 72, line_user_id: 'L-staff', role: 'agency', email: 'staff@example.invalid' }]],
  [/role='agency' AND agency_id/, [{ id: 73, line_user_id: 'L-agency', role: 'agency' }, { id: 72, line_user_id: 'L-staff', role: 'agency', email: 'staff@example.invalid' }]],
  [/role='training_center'/, [{ id: 74, line_user_id: 'L-center', role: 'training_center' }]],
  ...extra,
];

test('文件審核：還有待審文件、也沒有里程碑時不通知', async () => {
  const { deps, pushed } = fakeDeps(reviewHandlers([{ name: '護照', status: 'submitted', required: true }]));
  assert.equal(await notifyAfterDocumentReview({ workerId: 7 }, deps), 0);
  assert.deepEqual(pushed, []);
  const missing = fakeDeps([]);
  assert.equal(await notifyAfterDocumentReview({ workerId: 404 }, missing.deps), 0);
});

test('文件審核：一輪審完送一則摘要給工作者與上傳者，退件原因一次列出、文件名依語言顯示', async () => {
  const docs = [
    { name: '護照', status: 'approved', required: true },
    { name: '新護照', status: 'returned', review_reason: '照片模糊', required: true },
    { name: '其他', status: 'returned', review_reason: '', required: false },
  ];
  const { deps, pushed } = fakeDeps(reviewHandlers(docs), { languages: { 'L-staff': 'zh' } });
  const sent = await notifyAfterDocumentReview({ workerId: 7, submissionId: 9, actor: 'admin@example.invalid' }, deps);
  assert.equal(sent, 2);
  const workerText = textTo(pushed, 'L-worker');
  assert.match(workerText, /^📄 Document review result: 1\/2 approved\nNeeds correction \(2\):/, '工作者預設英文、不顯示自己的名字');
  assert.ok(workerText.includes('・New passport：照片模糊'), '退件通知的文件名稱依收件人語言翻譯');
  assert.ok(textTo(pushed, 'L-staff').includes('・新護照：照片模糊'), '中文收件人看中文名稱');
  assert.ok(workerText.includes(`・${documentDisplayName('其他', 'en')}：-`), '沒有原因顯示 -');
  assert.match(workerText, /Please correct them and upload again\.$/);
  assert.match(textTo(pushed, 'L-staff'), /^📄 文件審核結果：已通過 1\/2 份（工作者：Maria）/);
});

test('文件審核：初步審核通過與文件齊全的里程碑，會合併進摘要並通知仲介與訓練中心；操作者本人不收', async () => {
  const docs = [{ name: '護照', status: 'approved', required: true }];
  const { deps, pushed } = fakeDeps(reviewHandlers(docs), { languages: { 'L-worker': 'tl' } });
  const sent = await notifyAfterDocumentReview({ workerId: 7, submissionId: 9, actor: 'STAFF@example.invalid', gateOpened: true, docsComplete: true }, deps);
  assert.equal(sent, 3, '工作者、仲介、訓練中心各一則；上傳者就是操作者，不收');
  assert.deepEqual(pushed.map(item => item.to), ['L-worker', 'L-agency', 'L-center']);
  const workerText = textTo(pushed, 'L-worker');
  assert.match(workerText, /^📄 Resulta ng pagsusuri ng dokumento: 1\/1/);
  assert.match(workerText, /Naaprubahan na ang lahat/);
  assert.match(workerText, /Pumasa na ang iyong paunang pagsusuri/);
  assert.equal(textTo(pushed, 'L-agency'), '✅ 工作者「Maria」初步文件審核已通過，可以安排訓練。\n✅ 工作者「Maria」的所有必要文件都已通過審核。');
  assert.equal(textTo(pushed, 'L-center'), '✅ 工作者「Maria」初步文件審核已通過，可以安排訓練。', '訓練中心不收文件齊全通知');
});

test('文件審核：還有待審文件但達到里程碑時，只送里程碑；HR_NOTIFY_DOCUMENT_ROUND=0 關閉摘要', async t => {
  const docs = [{ name: '護照', status: 'submitted', required: true }];
  const { deps, pushed } = fakeDeps(reviewHandlers(docs));
  await notifyAfterDocumentReview({ workerId: 7, docsComplete: true }, deps);
  assert.equal(textTo(pushed, 'L-worker'), '✅ All required documents have been approved.');
  assert.deepEqual(pushed.map(item => item.to), ['L-worker', 'L-agency', 'L-staff'], '工作者與所屬仲介的所有會員');

  t.after(() => { delete process.env.HR_NOTIFY_DOCUMENT_ROUND; });
  process.env.HR_NOTIFY_DOCUMENT_ROUND = '0';
  const off = fakeDeps(reviewHandlers([{ name: '護照', status: 'approved', required: true }]));
  assert.equal(await notifyAfterDocumentReview({ workerId: 7 }, off.deps), 0);
});

test('發送：同一個會員只收一則；單一收件人失敗不影響其他人', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  const docs = [{ name: '護照', status: 'approved', required: true }];
  const handlers = reviewHandlers(docs, []);
  handlers.splice(2, 1, [/WHERE worker_id=\$1/, [{ id: 71, line_user_id: 'L-worker', role: 'worker' }, { id: 71, line_user_id: 'L-worker', role: 'worker' }]]);
  const { deps, pushed } = fakeDeps(handlers, { failInboxFor: 'L-worker' });
  const sent = await notifyAfterDocumentReview({ workerId: 7, submissionId: 9 }, deps);
  assert.equal(sent, 1);
  assert.deepEqual(pushed.map(item => item.to), ['L-staff']);
  assert.ok(errors.mock.calls.some(call => call.arguments[0] === 'hr_inbox_write_failed'));
});

const caseRow = stage => ({ stage, assigned_member_id: null, worker_id: 7, worker_name: 'Maria', worker_agency_id: 3, employer_id: 5, employer_name: '王先生', employer_agency_id: 1 });
const stageHandlers = (stage, claimed = true, extra = []) => [
  [/CREATE TABLE IF NOT EXISTS hr_stage_notices/, []],
  [/FROM hr_cases c/, [caseRow(stage)]],
  [/INSERT INTO hr_stage_notices/, claimed ? [{ case_id: 1 }] : []],
  ...extra,
  [/WHERE worker_id=\$1/, [{ id: 71, line_user_id: 'L-worker', role: 'worker' }]],
  [/role='agency' AND agency_id=\$1/, params => [{ id: params[0] === 3 ? 75 : 76, line_user_id: params[0] === 3 ? 'L-ph' : 'L-tw', role: 'agency' }]],
  [/WHERE employer_id=\$1/, [{ id: 77, line_user_id: 'L-employer', role: 'employer' }]],
];

test('案件里程碑：每位對象收到對應的文案，每個案件每個里程碑只通知一次', async () => {
  const { deps, pushed } = fakeDeps(stageHandlers('arrangement'));
  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'arrangement' }, deps), 4);
  assert.match(textTo(pushed, 'L-worker'), /^✈️ Your OEC and visa are complete!/);
  assert.equal(textTo(pushed, 'L-ph'), '✈️ 工作者「Maria」的 OEC 與簽證已完成。');
  assert.match(textTo(pushed, 'L-tw'), /入境後請安排抵台體檢/);
  assert.match(textTo(pushed, 'L-employer'), /（雇主：王先生）的 OEC 與簽證已完成，接下來安排入境/);

  const again = fakeDeps(stageHandlers('arrangement', false));
  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'arrangement' }, again.deps), 0);
  assert.deepEqual(again.pushed, []);
});

test('案件里程碑：沒有專屬文案的對象用一般版；案件負責人優先於仲介全體；不是里程碑或資料不符不通知', async () => {
  const assigned = [[/WHERE id=\$1 AND role='agency'/, [{ id: 78, line_user_id: 'L-assigned', role: 'agency' }]]];
  const handlers = stageHandlers('completed', true, assigned);
  handlers[1] = [/FROM hr_cases c/, [{ ...caseRow('completed'), assigned_member_id: 44, worker_agency_id: null }]];
  const { deps, pushed } = fakeDeps(handlers);
  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'completed' }, deps), 3);
  assert.deepEqual(pushed.map(item => item.to), ['L-worker', 'L-assigned', 'L-employer']);
  assert.match(textTo(pushed, 'L-assigned'), /^🎉 工作者「Maria」（雇主：王先生）的申辦程序已全部完成。$/);

  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'documents' }, fakeDeps([]).deps), 0);
  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'application' }, fakeDeps([[/FROM hr_cases c/, []]]).deps), 0);
  assert.equal(await notifyStageMilestone({ caseId: 1, toStage: 'application' }, fakeDeps(stageHandlers('documents')).deps), null, '交易還沒完成，稍後再試');
});

test('帳號狀態：停用、重新啟用、待審核申請被停用或刪除，各自送對應通知；狀態沒變不送', async () => {
  const cases = [
    [{ lineUserId: 'L1', role: 'worker', wasActive: true, nowActive: false }, 1, /^⚠️ Your account has been disabled/],
    [{ lineUserId: 'L1', role: 'employer', wasActive: false, nowActive: true }, 1, /^✅ 你的帳號已重新啟用/],
    [{ lineUserId: 'L1', role: null, requestedRole: 'worker', wasActive: true, nowActive: false }, 1, /^Your membership application was not approved/],
    [{ lineUserId: 'L1', role: null, wasActive: true, nowActive: false }, 0],
    [{ lineUserId: 'L1', role: null, wasActive: false, nowActive: true }, 0],
    [{ lineUserId: 'L1', role: 'worker', wasActive: true, nowActive: true }, 0],
    [{ lineUserId: ' ', role: 'worker', wasActive: true, nowActive: false }, 0],
  ];
  for (const [input, expected, pattern] of cases) {
    const { deps, pushed } = fakeDeps([], { memberRole: input.role || 'worker' });
    assert.equal(await notifyAccountStatusChange(input, deps), expected, JSON.stringify(input));
    if (pattern) assert.match(pushed[0].text, pattern);
  }
  const rejected = fakeDeps([], { memberRole: 'employer' });
  assert.equal(await notifyApplicationRejected({ lineUserId: 'L2', requestedRole: 'employer' }, rejected.deps), 1);
  assert.match(rejected.pushed[0].payload.texts.en, /^Your membership application was not approved/);
  assert.equal(await notifyApplicationRejected({ lineUserId: 'L2' }, rejected.deps), 0);
  assert.equal(await notifyApplicationRejected({ lineUserId: null, requestedRole: 'worker' }, rejected.deps), 0);
});

test('語言：收件匣存三語文案；工作者預設英文、其他人中文', async () => {
  const agency = fakeDeps([], { memberRole: 'agency' });
  await notifyAccountStatusChange({ lineUserId: 'L1', role: 'agency', wasActive: true, nowActive: false }, agency.deps);
  assert.match(agency.pushed[0].text, /^⚠️ 你的帳號已被管理員停用/);
  assert.ok(agency.pushed[0].payload.texts.en && agency.pushed[0].payload.texts.tl, '三語都存進收件匣');
  const worker = fakeDeps([]);
  await notifyAccountStatusChange({ lineUserId: 'L1', role: 'worker', wasActive: true, nowActive: false }, worker.deps);
  assert.match(worker.pushed[0].text, /^⚠️ Your account/);
});

const fakeInbox = () => { const rows = []; return { rows, create: async (memberId, kind, payload) => { rows.push({ memberId, kind, payload }); return rows.length; } }; };
const fakeWeb = (subs = {}, { failWith } = {}) => {
  const sent = []; const removed = [];
  return {
    sent, removed,
    subscriptionsFor: async keys => new Map(keys.filter(key => subs[key]).map(key => [key, subs[key]])),
    sendPush: async (sub, payload) => { if (failWith) throw failWith; sent.push({ endpoint: sub.endpoint, notice: JSON.parse(payload) }); },
    removeSubscription: async endpoint => { removed.push(endpoint); },
  };
};
const INTERVIEW_AT = '2027-01-05T06:00:00.000Z'; // 台灣 14:00

test('面試通知：一定寫入站內通知；沒有網頁推播時改寄 email 備援（不再用 LINE）', async () => {
  const { deps, mails } = fakeDeps([
    [/FROM hr_members WHERE worker_id=\$1/, [{ id: 1, line_user_id: 'Uen', role: 'worker', email: 'uen@example.invalid' }, { id: 2, line_user_id: 'Uzh', role: 'worker', email: null }]],
  ]);
  const inbox = fakeInbox();
  const sent = await notifyWorkerInterview({ workerId: 7, interviewAt: INTERVIEW_AT, method: 'line', location: '台北辦公室', note: '帶護照' }, { ...deps, inbox, webPush: fakeWeb() });
  assert.equal(sent, 2);
  assert.deepEqual(inbox.rows.map(row => [row.memberId, row.kind, row.payload.interviewAt, row.payload.location]), [[1, 'interview', INTERVIEW_AT, '台北辦公室'], [2, 'interview', INTERVIEW_AT, '台北辦公室']]);
  assert.equal(mails.length, 1, '只有沒收到推播且有 email 的人收到 email 備援');
  assert.equal(mails[0].to, 'uen@example.invalid');
  assert.match(mails[0].text, /Interview notice/);
  assert.match(mails[0].text, /2027\/01\/05 14:00（Taiwan time）/);
});

test('面試通知：裝置有收到網頁推播就不再寄 email；推播失效的訂閱會移除，改寄 email', async () => {
  const sub = { endpoint: 'https://push.example/1', lang: 'en' };
  const ok = fakeDeps([[/FROM hr_members WHERE worker_id=\$1/, [{ id: 5, line_user_id: 'U5', role: 'worker', email: 'u5@example.invalid' }]]]);
  const web = fakeWeb({ 'member:5': [sub] });
  const inbox = fakeInbox();
  assert.equal(await notifyWorkerInterview({ workerId: 7, interviewAt: INTERVIEW_AT }, { ...ok.deps, inbox, webPush: web }), 1);
  assert.equal(web.sent.length, 1);
  assert.equal(web.sent[0].notice.kind, 'notice');
  assert.match(web.sent[0].notice.title, /Interview notice/);
  assert.equal(ok.mails.length, 0, '網頁推播送到了，不寄 email');

  const gone = fakeDeps([[/FROM hr_members WHERE worker_id=\$1/, [{ id: 5, line_user_id: 'U5', role: 'worker', email: 'u5@example.invalid' }]]]);
  const goneWeb = fakeWeb({ 'member:5': [sub] }, { failWith: Object.assign(new Error('gone'), { statusCode: 410 }) });
  assert.equal(await notifyWorkerInterview({ workerId: 7, interviewAt: INTERVIEW_AT }, { ...gone.deps, inbox: fakeInbox(), webPush: goneWeb }), 1);
  assert.deepEqual(goneWeb.removed, [sub.endpoint]);
  assert.equal(gone.mails.length, 1, '推播失效後改寄 email 備援');
  assert.equal(gone.mails[0].to, 'u5@example.invalid');
});

test('面試通知：沒有啟用中的帳號回傳 0、時間不正確不通知', async () => {
  const none = fakeDeps([[/FROM hr_members WHERE worker_id=\$1/, []]]);
  const inbox = fakeInbox();
  assert.equal(await notifyWorkerInterview({ workerId: 8, interviewAt: INTERVIEW_AT }, { ...none.deps, inbox, webPush: fakeWeb() }), 0);
  assert.equal(await notifyWorkerInterview({ workerId: 8, interviewAt: 'bad' }, { ...none.deps, inbox, webPush: fakeWeb() }), 0);
  assert.equal(inbox.rows.length, 0);
});

test('報名班別通知：通知工作者（收件匣三語），查不到班別或沒有帳號就不發', async () => {
  const klass = [{ name: 'A1 班', exam_location: '台北考場', certification_name: '照顧服務員', center_name: '康樂訓練中心', start_on: '2027/02/01', end_on: '2027/04/01', exam_on: '2027/04/10' }];
  const { deps, pushed } = fakeDeps([
    [/FROM hr_tc_classes/, klass],
    [/FROM hr_members WHERE worker_id=\$1/, [{ id: 81, line_user_id: 'Uen', role: 'worker', email: null }, { id: 82, line_user_id: 'Uzh', role: 'worker', email: null }]],
  ], { languages: { Uzh: 'zh' } });
  assert.equal(await notifyWorkerEnrolled({ classId: 3, workerId: 7 }, deps), 2);
  assert.match(textTo(pushed, 'Uen'), /Class enrollment notice/);
  assert.match(textTo(pushed, 'Uen'), /"A1 班"/);
  assert.match(textTo(pushed, 'Uen'), /Training starts：2027\/02\/01/);
  assert.match(textTo(pushed, 'Uen'), /Exam location：台北考場/);
  assert.match(textTo(pushed, 'Uzh'), /報名班別通知/);
  assert.match(textTo(pushed, 'Uzh'), /開課日：2027\/02\/01/);
  assert.match(textTo(pushed, 'Uzh'), /考試日：2027\/04\/10/);

  const noExam = fakeDeps([[/FROM hr_tc_classes/, [{ ...klass[0], exam_on: null, exam_location: '' }]], [/FROM hr_members WHERE worker_id=\$1/, [{ id: 83, line_user_id: 'Ux', role: 'worker', email: null }]]]);
  assert.doesNotMatch(await (async () => { await notifyWorkerEnrolled({ classId: 3, workerId: 7 }, noExam.deps); return textTo(noExam.pushed, 'Ux'); })(), /Exam/);

  const missing = fakeDeps([[/FROM hr_tc_classes/, []]]);
  assert.equal(await notifyWorkerEnrolled({ classId: 99, workerId: 7 }, missing.deps), 0);
  const nobody = fakeDeps([[/FROM hr_tc_classes/, klass], [/FROM hr_members WHERE worker_id=\$1/, []]]);
  assert.equal(await notifyWorkerEnrolled({ classId: 3, workerId: 8 }, nobody.deps), 0);
});

test('面試通知沒送出時，依帳號狀況回報原因', async () => {
  const withRows = rows => ({ run: async () => rows });
  assert.equal(await diagnoseWorkerNoticeFailure(1, withRows([])), 'no_account');
  assert.equal(await diagnoseWorkerNoticeFailure(1, withRows([{ active: false }])), 'inactive');
  assert.equal(await diagnoseWorkerNoticeFailure(1, withRows([{ active: true }])), 'send_failed');
});

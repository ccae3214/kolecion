// 期限全鏈風險（第二輪第 16 項）迴歸測試：日期推算邊界、缺資料無法判定、
// 緩衝門檻、錨點優先序、預警發送窗、三語摘要。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deadlineChain, deadlineChainAnchor, deadlineChainShouldAlert,
  deadlineChainSummary, deadlineChainTrail, addChainMonths, chainDate,
  DEADLINE_CHAIN_LEAD_DAYS,
} from '../src/lib/hr-tc-deadline-chain.js';

const base = {
  today: '2026-12-22',
  trainingEndDate: '2027-01-10',
  examDate: '2027-01-12',
  certPlannedDate: '2027-01-27',
  expectedEntryDate: '2027-02-15',
};

test('全鏈日期齊全且緩衝充足 → ok，逐環緩衝正確', () => {
  const chain = deadlineChain(base);
  assert.equal(chain.status, 'tight'); // 考證緩衝只有 2 天
  assert.equal(chain.anchor.basis, 'expected_entry');
  // exam 緩衝 = 01-12 − (01-10+0) = 2 → 其實 <=3 會 tight；調整考證日再驗 ok
  const relaxed = deadlineChain({ ...base, examDate: '2027-01-15' });
  assert.equal(relaxed.status, 'ok');
  const exam = relaxed.links.find(link => link.key === 'exam');
  assert.equal(exam.bufferDays, 5);
  const cert = relaxed.links.find(link => link.key === 'certification');
  assert.equal(cert.bufferDays, 27 - 15 - DEADLINE_CHAIN_LEAD_DAYS.certification);
});

test('緩衝 0..3 天 → tight；緩衝為負 → late（邊界值）', () => {
  // 出發推估 = 取證 01-27 +1+1+1 = 01-30；錨點 02-02 → 緩衝 3 = tight 上界
  assert.equal(deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '2027-02-02' }).status, 'tight');
  assert.equal(deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '2027-02-03' }).status, 'ok');
  const late = deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '2027-01-29' });
  assert.equal(late.status, 'late');
  assert.equal(late.minBufferDays, -1);
  assert.equal(late.bottleneckKey, 'departure');
});

test('考證日在結訓日之前 → 該環緩衝為負 → late，瓶頸是考證', () => {
  const chain = deadlineChain({ ...base, examDate: '2027-01-09' });
  assert.equal(chain.status, 'late');
  assert.equal(chain.bottleneckKey, 'exam');
  assert.equal(chain.links.find(link => link.key === 'exam').bufferDays, -1);
});

test('缺入境錨點 → unknown 明說無法判定，不假裝安全', () => {
  const chain = deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '' });
  assert.equal(chain.status, 'unknown');
  assert.deepEqual(chain.missing, ['arrival_anchor']);
  assert.match(deadlineChainSummary('zh', chain), /無法判定/);
  assert.match(deadlineChainSummary('en', chain), /cannot be judged/);
  assert.match(deadlineChainSummary('tl', chain), /Hindi mahusgahan/);
});

test('缺考證日與取證預計日且未取證 → unknown 缺考證；有錨點也一樣', () => {
  const chain = deadlineChain({ ...base, examDate: '', certPlannedDate: '' });
  assert.equal(chain.status, 'unknown');
  assert.ok(chain.missing.includes('exam'));
});

test('缺考證日但有取證預計日 → 以取證日推算，不算缺資料', () => {
  const chain = deadlineChain({ ...base, examDate: '' });
  assert.notEqual(chain.status, 'unknown');
  assert.equal(chain.links.find(link => link.key === 'exam').estimated, true);
});

test('已取證：考證／取證環完成，PDOS/OEC 未排定用推估對錨點', () => {
  const chain = deadlineChain({
    today: '2026-12-22', trainingEndDate: '2026-12-01', examDate: '2026-12-03',
    certified: true, certIssuedDate: '2026-12-10', expectedEntryDate: '2026-12-31',
  });
  assert.equal(chain.status, 'ok');
  assert.equal(chain.projectedDeparture, '2026-12-24'); // PDOS 最快今天、OEC 明天、出發後天
  assert.equal(chain.links.find(link => link.key === 'certification').done, true);
});

test('考證日已過但未取證 → late（逾期環），即使錨點還很遠', () => {
  const chain = deadlineChain({
    today: '2026-12-22', trainingEndDate: '2026-12-01', examDate: '2026-12-05',
    certPlannedDate: '2027-03-01', expectedEntryDate: '2027-04-01',
  });
  assert.equal(chain.status, 'late');
  assert.equal(chain.bottleneckKey, 'exam');
});

test('預計取證日已過但未取得 → late', () => {
  const chain = deadlineChain({
    today: '2026-12-22', trainingEndDate: '2026-11-20', examDate: '2026-11-25',
    certPlannedDate: '2026-12-10', expectedEntryDate: '2027-02-01',
  });
  assert.equal(chain.status, 'late');
  assert.equal(chain.bottleneckKey, 'certification');
});

test('PDOS/OEC 已排定未來日期：緩衝照排定日算，排太晚擠壓出發 → late', () => {
  const chain = deadlineChain({
    ...base, examDate: '2027-01-15', pdosDate: '2027-02-10', oecDate: '2027-02-14',
    expectedEntryDate: '2027-02-15',
  });
  // 出發推估 = OEC 02-14 + 1 = 02-15，錨點緩衝 0 → tight（不是 late）
  assert.equal(chain.status, 'tight');
  assert.equal(chain.minBufferDays, 0);
  const later = deadlineChain({
    ...base, examDate: '2027-01-15', pdosDate: '2027-02-10', oecDate: '2027-02-15',
    expectedEntryDate: '2027-02-15',
  });
  assert.equal(later.status, 'late');
});

test('實際入境 → done，不再示警', () => {
  const chain = deadlineChain({ ...base, actualEntryDate: '2026-12-20', expectedEntryDate: '2026-12-01' });
  assert.equal(chain.status, 'done');
  assert.equal(deadlineChainShouldAlert(chain, '2026-12-22'), false);
});

test('錨點優先序：預定入境 > 案件預計開始 > 需求單預計開始 > 發文+9個月', () => {
  const all = {
    expectedEntryDate: '2027-01-01', caseExpectedStartDate: '2027-02-01',
    orderExpectedStartDate: '2027-03-01', orderIssueDate: '2026-06-01',
  };
  assert.equal(deadlineChainAnchor(all).basis, 'expected_entry');
  assert.equal(deadlineChainAnchor({ ...all, expectedEntryDate: '' }).basis, 'case_expected_start');
  assert.equal(deadlineChainAnchor({ ...all, expectedEntryDate: '', caseExpectedStartDate: '' }).basis, 'order_expected_start');
  const expiry = deadlineChainAnchor({ orderIssueDate: '2026-06-01' });
  assert.deepEqual(expiry, { date: '2027-03-01', basis: 'order_expiry' });
  assert.deepEqual(deadlineChainAnchor({}), { date: '', basis: '' });
});

test('加月月底夾住與無效日期正規化', () => {
  assert.equal(addChainMonths('2026-05-31', 9), '2027-02-28');
  assert.equal(addChainMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(chainDate('2026-02-30'), '');
  assert.equal(chainDate('2026-13-01'), '');
  assert.equal(chainDate('not-a-date'), '');
  assert.equal(chainDate('2026-12-22T10:00:00.000Z'), '2026-12-22');
});

test('跨年／閏年日期差正確', () => {
  const chain = deadlineChain({
    today: '2027-12-30', trainingEndDate: '2027-12-31', examDate: '2028-01-05',
    certPlannedDate: '2028-01-16', expectedEntryDate: '2028-02-29',
  });
  assert.equal(chain.status, 'ok');
  assert.equal(chain.links.find(link => link.key === 'exam').bufferDays, 5);
});

test('預警發送窗：45 天內才通知，太遠／逾期太久／unknown 不通知', () => {
  const tightSoon = deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '2027-02-01' });
  assert.equal(tightSoon.status, 'tight');
  assert.equal(deadlineChainShouldAlert(tightSoon, '2026-12-22'), true); // 瓶頸出發 01-30，39 天後
  const tightFar = deadlineChain({
    today: '2026-12-22', trainingEndDate: '2027-06-01', examDate: '2027-06-06',
    certPlannedDate: '2027-06-15', expectedEntryDate: '2027-06-20',
  });
  assert.equal(tightFar.status, 'tight');
  assert.equal(deadlineChainShouldAlert(tightFar, '2026-12-22'), false);
  const unknown = deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '' });
  assert.equal(deadlineChainShouldAlert(unknown, '2026-12-22'), false);
});

test('三語摘要與逐環文字都產出，推估環有標記', () => {
  const chain = deadlineChain({ ...base, examDate: '2027-01-15', expectedEntryDate: '2027-01-29' });
  for (const lang of ['zh', 'en', 'tl']) {
    assert.ok(deadlineChainSummary(lang, chain).length > 10);
    assert.match(deadlineChainTrail(lang, chain), /PDOS/);
  }
  assert.match(deadlineChainTrail('zh', chain), /推估/);
  assert.match(deadlineChainSummary('zh', chain), /來不及/);
});

// ---- 仲介今天頁列（/api/hr 既有欄位推算） ----
import { deadlineChainRows } from '../src/lib/hr-agency-today.js';
import { notifyTcAgencyAlert, TC_AGENCY_ALERT_KINDS } from '../src/lib/hr-member-notices.js';
import { readFile } from 'node:fs/promises';

test('仲介今天頁：late/tight 列出、unknown/ok/已結案不列', () => {
  const data = {
    cases: [
      { id: 1, worker_id: 7, worker_name: 'Maria', status: 'open', expected_start_date: '2027-01-29' },
      { id: 2, worker_id: 8, worker_name: 'Ana', status: 'open', expected_start_date: null },
      { id: 3, worker_id: 9, worker_name: 'Rosa', status: 'closed', expected_start_date: '2027-01-29' },
    ],
    trainingEnrollments: [7, 8, 9].map(workerId => ({
      worker_id: workerId, class_name: 'A班', training_end_date: '2027-01-10',
      exam_date: '2027-01-15', certificate_issue_date: '2027-01-27',
      certificate_issue_source: 'planned', certification_record_status: 'pending',
    })),
    applicationSteps: [], jobOrders: [], orderCandidates: [],
  };
  const rows = deadlineChainRows(data, '2026-12-22');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].chainStatus, 'late');
  assert.equal(rows[0].target.caseId, 1);
});

test('期限全鏈通知：中心＋菲律賓仲介完整版、雇主摘要、寫節流紀錄', async () => {
  assert.ok(TC_AGENCY_ALERT_KINDS.includes('deadline_chain'));
  const pushed = [];
  const registry = new Map();
  const register = rows => { for (const row of rows || []) if (row?.id) registry.set(row.id, row); return rows; };
  const log = [];
  const run = async (sql, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS hr_tc_agency_alert_log/.test(sql)) return [];
    if (/SELECT last_sent_at FROM hr_tc_agency_alert_log/.test(sql)) return [];
    if (/INSERT INTO hr_tc_agency_alert_log/.test(sql)) { log.push(params); return []; }
    if (/FROM hr_workers w WHERE w\.id = ANY/.test(sql)) return [{ id: 7, name: 'Maria', agency_id: 3, employer_id: 9, employer_name: 'Employer' }];
    if (/role='agency' AND agency_id/.test(sql)) return register([{ id: 73, line_user_id: 'L-ph', role: 'agency' }]);
    if (/role='training_center'/.test(sql)) return register([{ id: 55, line_user_id: 'L-center', role: 'training_center' }]);
    if (/employer_id=\$1/.test(sql)) return register([{ id: 91, line_user_id: 'L-employer', role: 'employer' }]);
    return [];
  };
  const inbox = { create: async (memberId, kind, payload) => {
    const member = registry.get(memberId) || {};
    pushed.push({ to: member.line_user_id || `member:${memberId}`, texts: payload.texts || {} });
    return pushed.length;
  } };
  const deps = { run, inbox, webPush: { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} }, mail: async () => {} };
  const sent = await notifyTcAgencyAlert({
    kind: 'deadline_chain', ref: 'enrollment:1:late:departure', workerId: 7, centerId: 5,
    className: 'A班', cooldownDays: 7,
    detail: language => ({ zh: '緩衝 -1 天', en: 'buffer -1 day', tl: 'buffer -1 araw' })[language] || '',
  }, deps);
  assert.equal(sent, 3);
  assert.match(pushed.find(item => item.to === 'L-ph').texts.zh, /期限全鏈風險/);
  assert.match(pushed.find(item => item.to === 'L-ph').texts.en, /buffer -1 day/, 'detail 依語言組裝');
  assert.match(pushed.find(item => item.to === 'L-center').texts.zh, /學員「Maria」/);
  assert.match(pushed.find(item => item.to === 'L-employer').texts.zh, /來台時程提醒/);
  assert.doesNotMatch(pushed.find(item => item.to === 'L-employer').texts.zh, /緩衝/, '雇主摘要不含內部細節');
  assert.equal(log.length, 1);
});

test('接線：中心 API 回傳全鏈、提醒排程掃描、今天頁與學員列顯示', async () => {
  const read = path => readFile(new URL(path, import.meta.url), 'utf8');
  const [route, reminders, workspace, agencyToday] = await Promise.all([
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/lib/hr-tc-reminders-store.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
    read('../src/components/HrAgencyToday.jsx'),
  ]);
  assert.match(route, /readDeadlineChains/);
  assert.match(route, /deadlineChains/);
  assert.match(reminders, /deadlineChainReminders/);
  assert.match(reminders, /kind: 'deadline_chain'/);
  assert.match(workspace, /期限全鏈風險/);
  assert.match(workspace, /deadlineChainSummary/);
  assert.match(agencyToday, /deadline-chain/);
});

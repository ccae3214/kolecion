// 2026-12-02 第二輪四方測試「待處理」項目的回歸測試。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { workspaceTasks } from '../src/lib/hr-workflow.js';
import { tlText } from '../src/lib/language.js';
import { translateEmployerPattern } from '../src/lib/hr-translations-employer.js';
import { HR_INLINE_HELP_ROLES } from '../src/lib/hr-help-events.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const portal = read('../src/components/HrMemberPortal.jsx') + read('../src/components/HrPortalStyles.jsx');
const agencyToday = read('../src/components/HrAgencyToday.jsx');
const agencyTodayLib = read('../src/lib/hr-agency-today.js');

const agency = (extra = {}) => ({
  role: 'agency', agencyType: 'taiwan', agencyId: 9, agencyProfileGaps: ['phone', 'contact', 'license'],
  jobOrders: [{ id: 1, status: 'open', headcount: 1 }], orderAgencies: [{ id: 10, job_order_id: 1, taiwan_agency_id: 9, broker_member_id: 5 }],
  orderRoutes: [{ id: 20, order_agency_id: 10, job_order_id: 1, philippines_agency_id: 4 }], orderCandidates: [], requirements: [], workers: [], ...extra,
});

test('仲介「下一步」：真正的待辦排在補機構資料之前，缺漏改成附註', () => {
  const docs = workspaceTasks(agency({ requirements: [{ status: 'submitted' }, { status: 'approved' }] }));
  assert.equal(docs.title, '審核工作者送來的文件');
  assert.equal(docs.count, 1);
  assert.deepEqual(docs.notice, { text: '另有 3 項機構資料待補', action: '前往機構資料', tab: 'basic' });

  const interview = workspaceTasks(agency({ orderCandidates: [{ id: 1, job_order_id: 1, route_id: 20, status: 'scheduled' }] }));
  assert.equal(interview.title, '確認已排定的面試');
  assert.equal(interview.count, 1);

  const unassigned = workspaceTasks(agency({ orderAgencies: [{ id: 10, job_order_id: 1, taiwan_agency_id: 9, broker_member_id: null }] }));
  assert.equal(unassigned.title, '指派負責業務');

  assert.equal(workspaceTasks(agency()).title, '先補齊仲介機構資料', '沒有其他待辦時才請他補資料');
  assert.equal(workspaceTasks(agency({ agencyProfileGaps: [] })).title, '今天要推');
});

test('菲律賓仲介：收到需求但還沒指定時，下一步是指定工作者', () => {
  const data = agency({ agencyType: 'philippines', agencyId: 4, agencyProfileGaps: [], workers: [{ id: 7, agency_id: 4 }] });
  assert.equal(workspaceTasks(data).title, '指定工作者給雇主');
  assert.equal(workspaceTasks({ ...data, workers: [] }).title, '新增你負責的工作者');
  assert.equal(workspaceTasks({ ...data, orderCandidates: [{ route_id: 20, job_order_id: 1, status: 'proposed' }] }).title, '今天要推');
});

test('首頁數字一致：仲介看到已排定的面試；工作者待辦計數與待辦清單同一口徑（第四輪第 4 項）', () => {
  assert.ok(agencyToday.includes('面試安排中 ${s.interviews}')); assert.ok(agencyTodayLib.includes("candidate.status === 'scheduled'"));
  assert.ok(!portal.includes('<span>待面試指定</span>'));
  assert.ok(portal.includes('openTasks.filter(task=>Number(task.case_id)===Number(item.id)).length} 項待辦'));
});

test('來台程序：案件清單可開合、可搜尋，只有一件時直接展開', () => {
  assert.ok(portal.includes('const open=openProcessCases[caseItem.id]??workerCases.length===1;'));
  assert.ok(portal.includes('className="process-case-toggle" aria-expanded={open}'));
  // 第三輪第 12 項：搜尋欄常駐，不再依案件筆數消失。
  assert.ok(portal.includes('<HrSearchBar value={processCaseQuery}'));
  assert.ok(portal.includes('<h2>來台程序</h2>'));
});

test('不再使用 window.confirm，全部改成站內確認框', () => {
  for (const file of ['HrAgencyCertifications', 'HrAgencyProfile', 'HrCandidateDeposit', 'HrEmployerDocuments', 'HrManagement', 'HrMemberPortal', 'HrTrainingCenterWorkspace']) {
    const source = read(`../src/components/${file}.jsx`);
    assert.ok(!/window\.confirm\(/.test(source), `${file} 還有 window.confirm`);
    assert.ok(source.includes('hrConfirm('), `${file} 應改用 hrConfirm`);
  }
  const dialog = read('../src/components/HrConfirmDialog.jsx');
  assert.ok(dialog.includes('role="alertdialog"'));
  assert.ok(dialog.includes("if (event.key === 'Escape')"));
});

test('DATE 欄位以字串回傳，主機不是 UTC 時不會少一天', () => {
  assert.ok(read('../src/lib/db.js').includes('pkg.types.setTypeParser(1082, value => value);'));
});

test('手機版：聊天室打開時捲到輸入框、標題可兩行、底部選單平分不切掉更多', () => {
  const chat = read('../src/components/HrChat.jsx');
  assert.ok(chat.includes("const delta=fitsBetween?rect.bottom-(navTop-8):rect.top-(headerBottom+8);"));
  assert.ok(chat.includes('window.scrollTo({top:Math.max(0,window.scrollY+delta)})'));
  assert.ok(!chat.includes('conversationRef.current?.scrollIntoView'), '外層 overflow:hidden，不能用 scrollIntoView');
  assert.match(read('../src/components/hr-member-admin-theme.css'), /-webkit-line-clamp: 2;/);
  const nav = read('../src/components/hr-member-mobile-nav.css');
  // 第二輪第 4 項：5 項平分寬度（flex 1 1 0、min-width 0），360px 也排得下「更多」；
  // 長標籤改在按鈕內換行，不再靠 min-content＋橫滑把最後一項切掉。
  assert.ok(nav.includes('flex: 1 1 0;') && nav.includes('min-width: 0;'));
  assert.ok(!nav.includes('min-width: min-content;'));
  assert.ok(portal.includes('radial-gradient(farthest-side at 100% 50%'), '表格右側被切掉時有捲動陰影');
});

test('菲律賓語：含數字的句型也翻譯；訓練課程說明與案件數有菲律賓語', () => {
  assert.equal(tlText('0 of 20 units completed'), 'Natapos ang 0 sa 20 yunit');
  assert.equal(tlText('Learning: Mandarin A1'), 'Pinag-aaralan: Mandarin A1');
  assert.equal(tlText('· 36 words'), '· 36 salita');
  assert.equal(tlText('Filled in automatically from the hire on job order #9'), 'Awtomatikong napunan mula sa pagtanggap sa job order #9');
  assert.equal(tlText('Close'), 'Isara', '字典仍然優先');
  assert.equal(translateEmployerPattern('由需求單 #9 面試錄用自動帶入', v => v), 'Filled in automatically from the hire on job order #9');
  assert.equal(translateEmployerPattern('另有 3 項機構資料待補', v => v), '3 agency profile items still missing');
  assert.ok(read('../src/components/HrWorkerTraining.jsx').includes('Ipinapakita ang mga petsa'));
  assert.ok(read('../src/components/HrMemberAgencyRecords.jsx').includes('pickLang(lang, `${count} 件`,'));
});

test('切換分頁時第一批翻譯在重畫前完成，並依文件順序處理', () => {
  const translations = read('../src/lib/hr-translations.jsx');
  assert.ok(translations.includes('if (!frame && pending.size) translateAddedNodes();'));
  assert.ok(translations.includes('queue.push(...[...pending].reverse());'));
});

test('用語、對比與無障礙', () => {
  assert.ok(!/>查看赴台程序</.test(portal) && portal.includes('>查看必要文件與來台程序<'), '工作者文件與程序同一區塊、同一顆按鈕捲過去');
  assert.ok(read('../src/components/HrNextSteps.jsx').includes('到「來台程序」追蹤每個步驟'));
  assert.ok(portal.includes('--ink-3:#5f7067;'));
  assert.ok(read('../src/components/hr-member-admin-theme.css').includes('color: #66727a;'));
  assert.ok(HR_INLINE_HELP_ROLES.includes('agency_philippines'), '菲律賓仲介首頁只留一顆 Quick tour');
  assert.ok(read('../src/components/HrWorkerLearning.jsx').includes('aria-describedby={`unit-title-${item.id}`}'));
});

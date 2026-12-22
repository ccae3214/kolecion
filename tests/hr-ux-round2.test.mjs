// 2026-12-02 第二輪四方 UI/UX 測試的修正回歸測試。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { translateEmployerPattern } from '../src/lib/hr-translations-employer.js';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const portal = read('../src/components/HrMemberPortal.jsx') + read('../src/components/HrPortalStyles.jsx');
const tabs = read('../src/components/HrAgencyWorkspaceTabs.jsx');
const login = read('../src/app/hr/login/page.jsx');
const shortlist = read('../src/components/HrEmployerShortlist.jsx');
const api = read('../src/app/api/hr/route.js');
const learning = read('../src/components/HrWorkerLearning.jsx');
const translations = read('../src/lib/hr-translations.jsx');
const en = text => translateEmployerPattern(text, value => value);

test('登入：密碼錯誤時 next-auth 仍回 ok:true，要同時檢查 error 才算登入成功', () => {
  assert.ok(login.includes('if (result?.ok && !result?.error) router.replace(\'/\');'));
  assert.ok(!/if \(result\?\.ok\) router\.replace/.test(login), '只看 ok 會讓密碼錯誤時直接跳回空白登入頁');
});

test('需求單開合鈕的權重高於通用的綠色按鈕，標題不再是深綠底綠字', () => {
  assert.match(portal, /\.hr-member-shell \.hr-member-card \.job-order-toggle,[^{]*\{[^}]*background:transparent;[^}]*box-shadow:none/);
  assert.ok(!portal.includes('.hr-member-shell .job-order-toggle{display:flex'), '舊的低權重規則應已移除');
});

test('操作結果改成黏在頁首下方的提示列，成功訊息會自動收起', () => {
  assert.ok(portal.includes('className="hr-request-success hr-portal-toast" role="status"'));
  assert.ok(portal.includes('className="hr-request-error hr-portal-toast" role="alert"'));
  assert.match(portal, /\.hr-member-shell \.hr-portal-toast\{position:sticky;top:76px/);
  assert.ok(portal.includes("setTimeout(()=>setOperationMessage(''),6000)"));
});

test('挑選區：確認挑選的結果顯示在待確認清單區塊，不在頁面上方', () => {
  const section = shortlist.slice(shortlist.indexOf('<section className={styles.shortlist}'));
  assert.ok(section.includes('{notice && <p className={notice === \'failed\' ? styles.error : styles.notice}'));
  const before = shortlist.slice(0, shortlist.indexOf('<section className={styles.shortlist}'));
  assert.ok(!before.includes('{notice && <p'), '頁面上方不應再有挑選結果訊息');
});

test('錄用／未錄用改用站內確認框，並回傳與顯示新案件編號', () => {
  assert.ok(!/interviewDecision[^\n]*window\.confirm/.test(portal), '錄用不可再用 window.confirm（內嵌瀏覽器會自動取消）');
  assert.ok(portal.includes('function interviewDecision(candidate,status,order){setDecisionDraft({candidate,status,order});}'));
  assert.ok(portal.includes('aria-labelledby="decision-title"'));
  assert.ok(portal.includes("interviewDecision(candidate,'passed',order)") && portal.includes("interviewDecision(candidate,'rejected',order)"));
  assert.ok(portal.includes('已錄用 ${candidate.worker_name}，已建立案件 ${body.case_number}。可到「來台程序」追蹤辦件。'));
  assert.ok(api.includes('createdCaseNumber=caseNumber;'));
  assert.ok(api.includes('case_number:createdCaseNumber'));
  assert.equal(en('已錄用 Maria，已建立案件 HR-20261202-ABC123。可到「來台程序」追蹤辦件。'), 'Hired Maria. Case HR-20261202-ABC123 has been created; follow it in “Taiwan application process”.');
  assert.equal(en('確認錄用 Maria？'), 'Hire Maria?');
  assert.equal(en('已將 Maria 標記為未錄用。'), 'Marked Maria as not hired.');
});

test('雇主首頁的進度條：三併一後進度在需求列上，展開看 OrderJourney', () => {
  assert.ok(portal.includes('className="job-order-next"'), '收合列上就看得到下一步進度');
  assert.ok(portal.includes('<OrderJourney order={order} data={data}/>'), '展開需求看完整進度條');
  assert.ok(!portal.includes("'需求已建立','收到指定','安排面試','完成錄用'"));
});

test('面試時間不能選到過去', () => {
  assert.ok(portal.includes('min:interviewIsoToInput(new Date().toISOString())'));
  assert.ok(portal.includes('<input type="datetime-local" required value={interviewDraft.value} min={interviewDraft.min}'));
});

test('英文與菲律賓語：頁尾與證照區不再出現中文', () => {
  assert.ok(portal.includes("pickLang(lang,'資料僅供授權帳號查閱。','Data is available to authorized accounts only.','Available lamang ang data sa mga awtorisadong account.')"));
  assert.ok(translations.includes("'未開始': 'Not started', '考照中': 'Taking the exam', '案件必備證照與取證進度': 'Required certificates for this case and progress',"));
  assert.ok(TL_DICTIONARY['Taking the exam']);
  assert.ok(TL_DICTIONARY['Required certificates for this case and progress']);
  assert.ok(TL_DICTIONARY['Not started']);
});

test('手機版文件篩選鈕：長標籤換到第二排，不疊在隔壁按鈕上', () => {
  assert.ok(portal.includes('.hr-member-shell .doc-filter-bar{overflow:visible;flex-wrap:wrap;gap:6px}'));
  assert.ok(portal.includes('.hr-member-shell button.doc-filter{flex:1 1 auto;'));
  assert.ok(portal.includes('.hr-member-shell .order-filter-bar{overflow-x:auto;flex-wrap:nowrap;gap:6px}'));
});

test('菲律賓仲介指定成功後清空表單', () => {
  // 指定送出在成員端 handler（submitWorkflow），成功後由共用分頁表單清空。
  assert.ok(portal.includes("submitCandidate: (route, workerId, notes) => submitWorkflow({type:'job-order-candidate',routeId:route.id,workerId,notes})"));
  // 多選批次指定（第 15 項）：一位走單筆、多位走批次，成功後一樣清空表單。
  assert.ok(tabs.includes("handlers.submitCandidate(route, workerIds[0], fields.get('notes'))"));
  assert.ok(tabs.includes('handlers.submitCandidatesBatch(route, workerIds'));
  assert.ok(tabs.includes('if (ok) form.reset();'));
});

test('課程單元的時數與詞彙數之間有分隔符號', () => {
  assert.ok(learning.includes("{item.hours && parseVocabularyEntries(item.vocabulary).length ? <small aria-hidden=\"true\">{' · '}</small> : null}"));
});

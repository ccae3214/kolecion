// CSS 綠磚批次升權重迴歸測試（PR #299，CI 重跑）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// 2026-12-22 盤點（PR #295 同類）：PortalStyles 通用主按鈕規則
// 「.hr-member-shell .hr-member-card button」權重 0,2,1（綠漸層底、白字），
// 蓋掉卡片內淺色／chip／tab／清單列／危險色按鈕。批次修法是把這些按鈕
// 選擇器升到 0,3,0 以上（重複 class 或祖先鏈），不動通用規則本身。
// 這支測試逐一斷言修過的選擇器還在、且權重確實高過通用規則，
// 避免日後有人把三重 class「整理」回單一 class 時綠磚復發。

// 簡化版權重計算：只處理本專案用到的選擇器形狀
// （class、元素、:hover/:disabled/:focus-visible、:not(...)、屬性選擇器）。
function specificity(selector) {
  let rest = selector;
  let classes = 0;
  let elements = 0;
  // :not(...) 本身不計，括號內的參數計入
  rest = rest.replace(/:not\(([^)]*)\)/g, ' $1 ');
  classes += (rest.match(/\.[a-zA-Z_-][\w-]*/g) || []).length;
  classes += (rest.match(/\[[^\]]*\]/g) || []).length;
  classes += (rest.match(/:(hover|disabled|focus-visible|focus|active|checked)\b/g) || []).length;
  const withoutClasses = rest
    .replace(/\.[a-zA-Z_-][\w-]*/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/:[a-z-]+/g, ' ');
  elements += (withoutClasses.match(/\b[a-z][a-z0-9]*\b/g) || []).length;
  return [0, classes, elements];
}

const GENERIC = [0, 2, 1]; // .hr-member-shell .hr-member-card button
const beatsGeneric = selector => {
  const [a, b, c] = specificity(selector);
  return a > GENERIC[0] || (a === GENERIC[0] && (b > GENERIC[1] || (b === GENERIC[1] && c > GENERIC[2])));
};

// [檔案, 選擇器]：已確認清單 1–9 ＋ 驗證後成立的高度疑似。
const FIXED = [
  // 已確認
  ['src/components/HrCaseFeesAdmin.module.css', '.tab.tab.tab'],
  ['src/components/HrCaseFeesAdmin.module.css', '.tabActive.tabActive.tabActive'],
  ['src/components/HrMemberPortal.jsx', '.hr-member-shell .hr-member-card .workspace-more-list button'],
  ['src/components/HrMemberPortal.jsx', '.hr-member-shell .hr-member-card button.application-form-link'],
  ['src/components/HrOrderAssist.module.css', '.assist.assist .btn'],
  ['src/components/HrOrderAssist.module.css', '.assist.assist .btnPrimary'],
  ['src/components/HrOrderAssist.module.css', '.assist.assist .btnDanger'],
  ['src/components/HrPostArrival.module.css', '.filter.filter.filter'],
  ['src/components/HrPostArrival.module.css', '.filterActive.filterActive.filterActive'],
  ['src/components/HrPostArrival.module.css', '.smallButton.smallButton.smallButton'],
  ['src/components/HrPostArrival.module.css', '.searchBox.searchBox.searchBox button'],
  ['src/components/HrStudentConsent.module.css', '.linkButton.linkButton.linkButton'],
  ['src/components/HrStudentConsent.module.css', '.smallButton.smallButton.smallButton'],
  ['src/components/HrActivityLog.module.css', '.filters.filters.filters button'],
  ['src/components/HrActivityLog.module.css', '.more.more.more button'],
  ['src/components/HrActivityLog.module.css', '.refresh.refresh.refresh'],
  ['src/components/HrActivityLog.module.css', '.sourceChip.sourceChip.sourceChip'],
  ['src/components/HrActivityLog.module.css', '.sourceChipActive.sourceChipActive.sourceChipActive'],
  ['src/components/HrActivityLog.module.css', '.empty.empty.empty button'],
  ['src/components/HrJourney.module.css', '.start.start .noticeLink'],
  ['src/components/HrJourney.module.css', '.empty.empty.empty button'],
  ['src/components/HrAgencyCertifications.module.css', '.actions.actions.actions button'],
  ['src/components/HrAgencyCertifications.module.css', '.item.item.item > button'],
  ['src/components/HrAgencyCertifications.module.css', '.form.form.form button'],
  ['src/components/HrCaseFees.module.css', '.btn.btn.btn'],
  ['src/components/HrCaseFees.module.css', '.btnPrimary.btnPrimary.btnPrimary'],
  ['src/components/HrCaseFees.module.css', '.link.link.link'],
  ['src/components/HrCaseFees.module.css', '.linkDanger.linkDanger.linkDanger'],
  // 高度疑似驗證成立（渲染在 .hr-member-card 內，至少一處）
  ['src/components/HrWorkerLearning.module.css', '.button.button.button'],
  ['src/components/HrWorkerLearning.module.css', '.buttonPrimary.buttonPrimary.buttonPrimary'],
  ['src/components/HrWorkerLearning.module.css', '.speakButton.speakButton.speakButton'],
  ['src/components/HrWorkerLearning.module.css', '.speakActive.speakActive.speakActive'],
  ['src/components/HrWorkerLearning.module.css', '.stepTab.stepTab.stepTab'],
  ['src/components/HrWorkerLearning.module.css', '.stepTabActive.stepTabActive.stepTabActive'],
  ['src/components/HrCandidateDeposit.module.css', '.button.button.button'],
  ['src/components/HrAgencyWorkerRequests.module.css', '.approve.approve.approve'],
  ['src/components/HrAgencyWorkerRequests.module.css', '.reject.reject.reject'],
  ['src/components/HrEmployerDocuments.module.css', '.actions.actions.actions button'],
  ['src/components/HrEmployerDocuments.module.css', '.upload.upload.upload button'],
  ['src/components/HrEmployerDocuments.module.css', '.upload.upload.upload .primary'],
  ['src/components/HrDocumentBatchUpload.module.css', '.remove.remove.remove'],
  ['src/components/HrDocumentBatchUpload.module.css', '.upload.upload.upload'],
  ['src/components/HrStepBatchBar.module.css', '.bar.bar.bar button'],
  ['src/components/HrMandarinTutor.module.css', '.tab.tab.tab'],
  ['src/components/HrMandarinTutor.module.css', '.tabActive.tabActive.tabActive'],
  ['src/components/HrMandarinTutor.module.css', '.btn.btn.btn'],
  ['src/components/HrMandarinTutor.module.css', '.btnPrimary.btnPrimary.btnPrimary'],
  ['src/components/HrMandarinTutor.module.css', '.iconBtn.iconBtn.iconBtn'],
];

test('批次修過的按鈕選擇器權重都高過 hr-member-card 通用綠底規則', () => {
  const cache = new Map();
  for (const [file, selector] of FIXED) {
    if (!cache.has(file)) cache.set(file, read(file));
    assert.ok(cache.get(file).includes(selector), `${file} 缺少選擇器 ${selector}`);
    assert.ok(beatsGeneric(selector), `${selector} 權重 ${specificity(selector)} 未高過通用規則 ${GENERIC}`);
  }
});

test('選中／危險變體與 base 同權重且定義在後，狀態色才勝出', () => {
  // [檔案, base 選擇器片段, 變體選擇器片段]：變體第二次出現（覆寫規則）要在 base 之後
  const pairs = [
    ['src/components/HrCaseFeesAdmin.module.css', '.tab.tab.tab,', '.tabActive.tabActive.tabActive{background:#14532d'],
    ['src/components/HrPostArrival.module.css', '.filter.filter.filter,', '.filterActive.filterActive.filterActive{background:#14532d'],
    ['src/components/HrOrderAssist.module.css', '.assist.assist .btn{', '.assist.assist .btnDanger{border-color:#f0cdc9;color:#b42318}'],
    ['src/components/HrCaseFees.module.css', '.link.link.link{', '.linkDanger.linkDanger.linkDanger{color:#8a1c10}'],
    ['src/components/HrWorkerLearning.module.css', '.stepTab.stepTab.stepTab {', '.stepTabActive.stepTabActive.stepTabActive { background: #1f7a4d'],
    ['src/components/HrMandarinTutor.module.css', '.tab.tab.tab {', '.tabActive.tabActive.tabActive { background: #edf6f2'],
    ['src/components/HrEmployerDocuments.module.css', '.actions.actions.actions a,', '.actions.actions.actions button{color:#b42318'],
  ];
  for (const [file, base, variant] of pairs) {
    const css = read(file);
    assert.ok(css.indexOf(base) >= 0, `${file} 缺少 base ${base}`);
    assert.ok(css.indexOf(variant) > css.indexOf(base), `${file} 變體 ${variant} 未定義在 base 之後`);
  }
});

test('通用綠底規則本身未被更動（長期 :where 降權重另案）', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /\.hr-member-shell \.hr-member-card button,[^{]*\{[^}]*background:linear-gradient\(135deg,var\(--g-700\),var\(--g-600\)\);color:#fff/);
});

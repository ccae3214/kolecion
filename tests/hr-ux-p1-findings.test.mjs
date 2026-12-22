// 2026-12-02 四方流程 UI/UX 審查的 P1 修正回歸測試。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { careRecipientMissing, careRecipientMissingMessage, CARE_CONDITIONS_MESSAGE, careRecipientError, MESSAGES } from '../src/lib/hr-employer-profile.js';
import { EMPLOYER_PROFILE_EN, translateEmployerPattern } from '../src/lib/hr-translations-employer.js';
import { ORDER_FILTER_EN } from '../src/lib/hr-translations-order-filter.js';
import { orderJourney } from '../src/lib/hr-workflow.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const portal = read('../src/components/HrMemberPortal.jsx') + read('../src/components/HrPortalStyles.jsx');
const tabs = read('../src/components/HrAgencyWorkspaceTabs.jsx');
const fields = read('../src/components/HrEmployerFields.jsx');
const tl = read('../src/data/tl-dictionary.js');

test('P1-1 被照顧人資料：只點名缺的欄位，伺服器端訊息維持不變', () => {
  const full = { relation: 'mother', age: '78', gender: 'female', conditions: ['transfer'] };
  assert.deepEqual(careRecipientMissing(full), []);
  assert.deepEqual(careRecipientMissing({ ...full, conditions: [] }), ['conditions']);
  assert.deepEqual(careRecipientMissing({}), ['relation', 'age', 'gender', 'conditions']);
  assert.equal(careRecipientMissingMessage(['conditions']), CARE_CONDITIONS_MESSAGE);
  assert.equal(careRecipientMissingMessage(['relation', 'conditions']), '請填寫被照顧人的關係、身體狀況。');
  assert.equal(careRecipientMissingMessage([]), '');
  // 伺服器端（API）仍回傳原本的完整訊息，舊的檢查與翻譯不受影響。
  assert.equal(careRecipientError({ ...full, conditions: [] }), MESSAGES.care);
});

test('P1-1 新訊息有英文與菲律賓語', () => {
  assert.equal(EMPLOYER_PROFILE_EN[CARE_CONDITIONS_MESSAGE], 'Select at least one health condition for the care recipient.');
  assert.equal(translateEmployerPattern('請填寫被照顧人的關係、身體狀況。', text => text), 'Please enter the care recipient’s relationship, health condition.');
  for (const zh of ['被照顧人身體狀況（可複選，至少一項）', '請至少勾選一項身體狀況。']) assert.ok(EMPLOYER_PROFILE_EN[zh], `缺少英文：${zh}`);
  for (const en of ['Select at least one health condition for the care recipient.', 'Select at least one health condition.', 'Care recipient’s health condition (select at least one)']) {
    assert.ok(tl.includes(`"${en}":`), `缺少菲律賓語：${en}`);
  }
});

test('P1-1 錯誤顯示在送出按鈕旁，並捲動、聚焦到第一個缺少的欄位', () => {
  assert.ok(portal.includes('const careMissing=needsCareRecipient(orderForm.jobType)?careRecipientMissing(orderForm.careRecipient):[];'));
  assert.ok(portal.includes('focusOrderField(form,careMissing[0]);'));
  assert.match(tabs, /<div className="order-create-actions form-wide">\{orderFormError\?<p className="hr-request-error order-create-error" role="alert" id="order-create-error">/);
  assert.ok(tabs.includes("aria-describedby={orderFormError?'order-create-error':undefined}"));
  // 伺服器回傳的錯誤也顯示在按鈕旁。
  assert.ok(portal.includes("{onError:message=>setOrderFormError({message,fields:[]})}"));
  assert.match(tabs, /function focusOrderField\(form, field\) \{[\s\S]*?\[data-care-field="\$\{field\}"\][\s\S]*?scrollIntoView[\s\S]*?focus\(\{ preventScroll: true \}\)/);
  for (const key of ['relation', 'age', 'gender', 'conditions']) assert.ok(fields.includes(`data-care-field="${key}"`), `缺少 data-care-field=${key}`);
  assert.ok(fields.includes("aria-invalid={bad('conditions') || undefined}"));
});

test('P1-2 頁首 span 樣式只套用在標題區，不再把按鈕文字強制顯示成白字', () => {
  assert.ok(portal.includes('.hr-member-shell .hr-member-header>div:first-child span{display:block;color:rgba(255,255,255,.78)'));
  assert.ok(!portal.includes('.hr-member-shell .hr-member-header span{'));
  const mobile = read('../src/components/hr-member-mobile-nav.css');
  assert.ok(mobile.includes('body .hr-member-shell .hr-member-header>div:first-child span,'));
  assert.ok(!/body \.hr-member-shell \.hr-member-header span,/.test(mobile));
  // 「加到手機桌面」在窄螢幕只留圖示（模組本身的規則，原本被上面的全域規則蓋掉）。
  assert.match(read('../src/components/HrInstallApp.module.css'), /@media \(max-width:520px\)\{\.label\{display:none\}/);
});

test('P1-2 工作區標題是單一文字節點，英文／菲律賓語不會把角色名與「工作區」黏在一起', () => {
  assert.ok(portal.includes("<h1>{`${data.role==='agency'?(data.agencyType==='taiwan'?'台灣仲介':'菲律賓仲介'):(labels[data.role] || data.roleName)}工作區`}</h1>"));
});

test('P1-3 挑選區瀏覽方式切換：選中深綠底白字，權重蓋過會員頁的綠色按鈕', () => {
  const css = read('../src/components/HrEmployerShortlist.module.css');
  assert.match(css, /\.root\.root\.root \.modes button\[aria-pressed=true\] \{ background:var\(--sw-accent\); border-color:var\(--sw-accent\); color:var\(--sw-white\); \}/);
  assert.match(css, /\.root\.root\.root button \{[^}]*background:var\(--sw-white\); color:var\(--sw-ink\)/);
  assert.ok(!/(^|[^.t])\.root\.root button/m.test(css), '還有權重不足的 .root.root button 規則');
});

test('P1-4 已派送但沒有人選時，提示雇主可以自己挑；挑選成功不再說「指定」', () => {
  const flow = orderJourney({ id: 1, status: 'open', headcount: 1 }, [{ id: 10, job_order_id: 1 }], [{ id: 20, order_agency_id: 10 }], []);
  assert.equal(flow.next, '尚無人選：雇主可按「挑選人選」自行挑選，或等待菲律賓仲介指定。');
  assert.ok(portal.includes("payload.type==='job-order-employer-candidate')setOperationMessage('已挑選人選，接著可安排面試。');"));
  // 三併一後提示在需求列上（job-order-next 顯示 flow.next），挑選入口在展開的需求列內
  assert.ok(portal.includes('className="job-order-next"') && portal.includes('>挑選人選</button>'));
  assert.equal(ORDER_FILTER_EN['已挑選人選，接著可安排面試。'], 'You picked the candidate. You can now schedule an interview.');
  assert.ok(tl.includes('"You picked the candidate. You can now schedule an interview.":'));
});

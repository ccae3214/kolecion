import test from 'node:test';
import assert from 'node:assert/strict';
import { canActOnOrder, isOrderActor, pickActorPrefix } from '../src/lib/hr-order-assist.js';
import { translateChatSystemPattern } from '../src/lib/hr-translations-chat.js';

const order = { employerId: 5, employerAgencyId: 2, taiwanAgencyId: 2 };
const taiwan = { role: 'agency', agency_type: 'taiwan', agency_id: '2' };

test('雇主本人、管理者、所屬台灣仲介可以處理需求單', () => {
  assert.ok(canActOnOrder({ role: 'employer', employer_id: '5' }, order));
  assert.ok(canActOnOrder({ role: 'admin' }, order));
  assert.ok(canActOnOrder(taiwan, order));
});

test('其他雇主、其他仲介、菲律賓仲介、工作者都不行', () => {
  assert.ok(!canActOnOrder({ role: 'employer', employer_id: 6 }, order));
  assert.ok(!canActOnOrder({ ...taiwan, agency_id: 3 }, order));
  assert.ok(!canActOnOrder(taiwan, { ...order, employerAgencyId: 3 }), '雇主換仲介後，舊仲介不可再操作');
  assert.ok(!canActOnOrder({ ...taiwan, agency_type: 'philippines' }, order));
  assert.ok(!isOrderActor({ role: 'worker' }));
  assert.ok(!isOrderActor(null));
});

test('聊天通知會標明代雇主操作者，英文介面也能翻譯', () => {
  assert.equal(pickActorPrefix('employer'), '');
  const message = '雇主 高高 已從需求單 #3 挑選工作者 Ana（家庭看護）。請台灣仲介與菲律賓仲介聯繫安排後續面試。';
  assert.match(translateChatSystemPattern(pickActorPrefix('admin') + message), /^A system administrator, on behalf of employer 高高, selected worker Ana/);
  assert.match(translateChatSystemPattern(pickActorPrefix('agency') + message), /^The Taiwan agency, on behalf of employer 高高, selected worker Ana/);
  assert.match(translateChatSystemPattern(message), /^Employer 高高 selected worker Ana/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(root, path), 'utf8');

test('learningLagging 查詢用 hr_tc_unit_progress 實際欄位 completed_at', () => {
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /MAX\(completed_at\) AS at FROM hr_tc_unit_progress/);
  assert.doesNotMatch(route, /MAX\(updated_at\) AS at FROM hr_tc_unit_progress/);
  const schema = read('src/lib/hr-training-center.js');
  const table = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS hr_tc_unit_progress'));
  assert.match(table.slice(0, 400), /completed_at TIMESTAMPTZ/);
});

test('工作者首頁只留下一步卡，文件移到我的資料', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /activeWorkspaceTab==='start'&&data\.role==='worker'&&<HrWorkerHomeCards/);
  assert.doesNotMatch(portal, /activeWorkspaceTab==='start'&&data\.role==='worker'&&<>[^]*?<MemberRoleHome/);
  assert.match(portal, /activeWorkspaceTab==='basic'&&data\.role==='worker'\)&&documentsExtra/);
  const cards = read('src/components/HrWorkerHomeCards.jsx');
  assert.equal((cards.match(/<section className="hr-member-card/g) || []).length, 1);
  assert.doesNotMatch(cards, /orders-eyebrow">(?:INTERVIEW|DEPARTURE|DEADLINES)</);
});

test('同意書文件手機不爆版：固定表格版面與 min-width 0', () => {
  const css = read('src/components/HrStudentConsent.module.css');
  assert.match(css, /\.document\{[^}]*grid-template-columns:minmax\(0,1fr\)[^}]*max-width:100%/);
  assert.match(css, /\.infoTable\{[^}]*table-layout:fixed[^}]*max-width:100%/);
  assert.match(css, /\.infoTable th,\.infoTable td\{[^}]*overflow-wrap:anywhere/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCaseStage, nextActionForStage } from '../src/lib/hr-case-flow.js';
import { CASE_STAGES, caseStageLabel } from '../src/lib/hr-case-stage-labels.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const base = { gateClosed: false, documentsOpen: false, trainingStatus: 'completed', certificationOpen: false, medicalStatus: 'passed', oecDone: true, visaDone: true, arrived: false, arrivalDocsDone: false };

test('未入境的已錄用案件階段是已錄用，入境後才完成', () => {
  assert.equal(computeCaseStage(base), 'hired');
  assert.equal(computeCaseStage({ ...base, arrived: true }), 'completed');
  assert.equal(caseStageLabel('hired'), '已錄用');
  assert.ok(CASE_STAGES.some(([key]) => key === 'hired'));
  assert.match(nextActionForStage('hired'), /等待工作者入境台灣/);
});

test('所有自動結案路徑都要求實際入境已登錄', () => {
  const migrations = read('src/lib/hr-migrations.js');
  // arrangement→completed、取消需求單補結案都帶 actual_entry 條件
  assert.match(migrations, /stage='arrangement'[\s\S]*?actual_entry/);
  assert.match(migrations, /close-cases-of-cancelled-orders[\s\S]*?actual_entry/);
  // 誤結案還原只還原自動結案備註者，手動結案不動
  assert.match(migrations, /reopen-auto-closed-not-arrived/);
  assert.match(migrations, /position\('案件自動結案' IN c\.notes\)>0/);
  assert.match(migrations, /stage='completed'[\s\S]*?stage='hired'|stage='hired'[\s\S]*?stage='completed'/);
});

test('手動結案未入境被擋下', () => {
  const route = read('src/app/api/hr/route.js');
  assert.match(route, /status === 'closed'[\s\S]*?actual_entry[\s\S]*?工作者尚未入境台灣，不能結案/);
});

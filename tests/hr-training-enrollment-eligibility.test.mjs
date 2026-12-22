import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { eligibleWorkersSql, centerScopeSql, missingDocumentsSql } from '../src/lib/hr-tc-eligibility.js';

const route = await readFile(new URL('../src/app/api/hr/training-center/route.js', import.meta.url), 'utf8');
const hrRoute = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');
const { TRAINING_CENTER_EN, translateTrainingCenterPattern } = await import('../src/lib/hr-translations-training.js');

test('學員報名資格：所有已建立的工作者皆可報名，不以文件擋人（缺文件持續顯示待補清單）', () => {
  const sql = eligibleWorkersSql('$1');
  assert.match(sql, /FROM hr_workers w/);
  assert.match(sql, /missing_documents/);
  assert.doesNotMatch(sql.slice(sql.indexOf('FROM hr_workers w')), /entry_gate/);
  assert.match(route, /missingByWorker/);
  assert.match(ui, /待補文件清單/);
});

test('第 13 項：報名名單與訓練安排名單同一套資格與中心範圍', () => {
  assert.match(route, /query\(eligibleWorkersSql\('\$1'\), \[center\.id\]\)/);
  const roster = hrRoute.slice(hrRoute.indexOf('trainingRoster = await query'));
  assert.match(roster, /centerScopeSql\('\$1', 'w\.id'\)/);
  assert.match(roster, /missingDocumentsSql\('w\.id'\)} AS missing_documents/);
  assert.doesNotMatch(roster, /training_status,'not_scheduled'\)<>'not_scheduled' OR NOT/, '舊初審資格已移除');
  assert.match(centerScopeSql('$1'), /scope_cl\.center_id<>\$1[\s\S]*training_end_date >= CURRENT_DATE/);
  assert.match(missingDocumentsSql('w.id'), /required AND d\.applicable/);
});

test('報名畫面：多選批次報名、額滿停用、說明文字有英文翻譯', () => {
  assert.match(ui, /const isFull = row => Boolean\(row\.capacity\) && enrolledIn\(row\)\.length >= row\.capacity;/);
  assert.match(ui, /disabled=\{saving \|\| !students\.length \|\| isFull\(row\)\}/);
  assert.match(ui, /type="checkbox" name=\{field\.name\}/);
  for (const text of [
    '所有工作者都已報名這個班別，沒有可再報名的工作者。',
    '找不到這位工作者。',
    '請選擇工作者。',
    '工作者（可多選）',
    '待補文件清單',
  ]) {
    assert.ok(TRAINING_CENTER_EN[text], `missing English translation: ${text}`);
    assert.ok(ui.includes(text) || route.includes(text), `text not used in code: ${text}`);
  }
  assert.equal(translateTrainingCenterPattern('報名到「初級看護班」'), 'Enroll in "初級看護班"');
});

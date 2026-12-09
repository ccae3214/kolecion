import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRAINING_CENTER_EN } from '../src/lib/hr-translations-training.js';
import { readFileSync as read } from 'node:fs';

const source = readFileSync(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');

test('報名視窗用可搜尋的工作者清單，不再是長下拉選單', () => {
  assert.match(source, /type: 'workerPicker'/);
  assert.ok(!/name: 'workerId'[^}]*type: 'select'/.test(source), '工作者欄位不可再是 select');
  assert.match(source, /function WorkerPicker/);
});

test('學員報名頁有搜尋，學員區塊是可捲動的直式清單', () => {
  assert.match(source, /studentQuery/);
  assert.match(source, /tc\.students/);
  const css = readFileSync(new URL('../src/components/HrTrainingCenterWorkspace.module.css', import.meta.url), 'utf8');
  assert.match(css, /\.students\{[^}]*max-height/);
  assert.match(css, /\.students\{[^}]*white-space:normal/);
});

test('新增的中文介面文字都有英文翻譯', () => {
  for (const text of ['搜尋工作者姓名或編號', '搜尋工作者', '沒有符合的工作者', '搜尋班別或學員姓名', '清除搜尋', '找不到符合的班別或學員', '換個關鍵字試試，或清除搜尋。']) {
    // 「搜尋工作者」「清除搜尋」已在共用字典 hr-translations.jsx，其餘在訓練中心字典。
    const shared = read(new URL('../src/lib/hr-translations.jsx', import.meta.url), 'utf8').includes(`'${text}':`);
    assert.ok(TRAINING_CENTER_EN[text] || shared, `${text} 缺英文翻譯`);
  }
});

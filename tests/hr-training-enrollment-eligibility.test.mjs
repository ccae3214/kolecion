import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { entryGateClosedSql } from '../src/lib/hr-requirements.js';

const route = await readFile(new URL('../src/app/api/hr/training-center/route.js', import.meta.url), 'utf8');
const hrRoute = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');
const { TRAINING_CENTER_EN, translateTrainingCenterPattern } = await import('../src/lib/hr-translations-training.js');

// 取出報名資格 SQL，並用真正的 entryGateClosedSql 展開，確認實際送進資料庫的內容。
const eligibleSql = new Function('entryGateClosedSql', `${route.match(/const ELIGIBLE_WORKERS_SQL = `[\s\S]*?`;\n/)[0]}; return ELIGIBLE_WORKERS_SQL;`)(entryGateClosedSql);

test('學員報名資格：所有已建立的工作者皆可報名，不以文件擋人（缺文件改為提示）', () => {
  assert.match(eligibleSql, /FROM hr_workers w/);
  assert.doesNotMatch(eligibleSql, /entry_gate|training_status/);
  assert.match(route, /missingDocuments/);
});

test('報名資格與訓練中心名單（trainingRoster）使用同一條件', () => {
  const roster = hrRoute.match(/trainingRoster = await query\(`([\s\S]*?)`\);/)[1];
  assert.match(roster, /d\.entry_gate AND d\.applicable/);
  assert.match(roster, /COALESCE\(h\.training_status,'not_scheduled'\)<>'not_scheduled' OR NOT \$\{entryGateClosedSql\('w\.id'\)\}/);
  assert.match(route, /import \{ entryGateClosedSql \} from '@\/lib\/hr-requirements';/);
});

test('報名畫面：沒有可報名工作者時說明原因，額滿班別停用報名，說明文字有英文翻譯', () => {
  assert.match(ui, /const isFull = row => Boolean\(row\.capacity\) && enrolledIn\(row\)\.length >= row\.capacity;/);
  assert.match(ui, /disabled=\{saving \|\| !students\.length \|\| isFull\(row\)\}/);
  assert.match(ui, /\{!students\.length && <p className=\{styles\.formHint\}>/);
  assert.match(ui, /if \(!available\.length\)/);
  for (const text of [
    '所有已建立的工作者皆可直接報名（若尚有未核准的必要文件，系統會自動在報名成功時給予提示）。',
    '目前沒有可報名的工作者：工作者需先通過初步文件審核（LCR Form 1-A、PSA 出生證明、護照三項中有兩項核准），才能報名班別。',
    '所有工作者都已報名這個班別，沒有可再報名的工作者。',
    '找不到這位工作者。',
    '請選擇工作者。',
    '這個班別已額滿。',
  ]) {
    assert.ok(TRAINING_CENTER_EN[text], `missing English translation: ${text}`);
    assert.ok(ui.includes(text) || route.includes(text), `text not used in code: ${text}`);
  }
  assert.equal(translateTrainingCenterPattern('報名到「初級看護班」'), 'Enroll in "初級看護班"');
});

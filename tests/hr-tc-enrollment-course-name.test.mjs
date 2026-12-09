import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRAINING_CENTER_EN, translateTrainingCenterPattern } from '../src/lib/hr-translations-training.js';

const ui = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');

// 訓練中心「學員報名」：班別欄、卡片模式、報名視窗都要看得到課程名稱（不只證照名稱）。
test('學員報名的班別欄與卡片欄位顯示證照與課程名稱', () => {
  assert.match(ui, /<strong>\{row\.name\}<\/strong><br \/>\{row\.certification_name\}\{row\.course_name && <><br \/><small>\{row\.course_name\}<\/small><\/>\}/);
  assert.match(ui, /label: '證照／課程', cardOnly: true, wide: true, cell: row => <>\{row\.certification_name\}\{row\.course_name && /);
  assert.ok(TRAINING_CENTER_EN['證照／課程'], '欄位標題要有英文');
});
test('報名視窗標題含證照與課程；沒有課程名稱時維持原本標題', () => {
  assert.ok(ui.includes("title: `報名到「${cls.name}」${cls.course_name ? `（${cls.certification_name} · ${cls.course_name}）` : ''}`"));
});
test('報名視窗標題的英文翻譯：有無課程名稱都能翻', () => {
  assert.equal(translateTrainingCenterPattern('報名到「2026 年 1 月班」'), 'Enroll in "2026 年 1 月班"');
  assert.equal(translateTrainingCenterPattern('報名到「2026 年 1 月班」（Caregiving NC2 · 照顧技巧）'), 'Enroll in "2026 年 1 月班" (Caregiving NC2 · 照顧技巧)');
});

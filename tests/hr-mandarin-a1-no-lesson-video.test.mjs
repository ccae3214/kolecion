import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('中文 A1 課程的教學影片已移除：影音檔不在 repo 裡', () => {
  for (const file of ['mandarin-a1-unit-1.mp4', 'mandarin-a1-unit-1.mp3']) assert.equal(existsSync(new URL(`../public/videos/${file}`, import.meta.url)), false, file);
});

test('學習頁不再有課程影片播放器、影音徽章或影片路徑', async () => {
  const component = await read('src/components/HrWorkerLearning.jsx');
  assert.doesNotMatch(component, /<video|<audio|showVideo|\/videos\/mandarin-a1-unit|unitBadgeVideo|filipinoUnitMediaUrls/);
  assert.doesNotMatch(await read('src/components/HrWorkerLearning.module.css'), /videoCard|videoPlayer|unitBadgeVideo/);
});

test('中文 A1 課程頁有「內容之後可能整改」的說明，單元清單與單元內容都會顯示，且有英文與菲律賓語', async () => {
  const component = await read('src/components/HrWorkerLearning.jsx');
  assert.match(component, /課程說明：這門中文 A1 課程的內容仍在持續調整，單元內容與教學影音之後可能會修改或重新製作/);
  assert.match(component, /About this course: the Mandarin A1 course is still being refined/);
  assert.match(component, /Paalala: Patuloy pang inaayos ang kursong Mandarin A1/);
  assert.equal((component.match(/\{courseNotice\}/g) || []).length, 2, '清單頁與單元頁各顯示一次');
  assert.match(component, /const courseNotice = isMandarinA1Course &&/);
});

test('訓練中心介紹影片（不是課程影片）仍然保留', async () => {
  assert.equal(existsSync(new URL('../public/videos/training-center-intro.mp4', import.meta.url)), true);
  assert.match(await read('src/components/HrTrainingCenterWorkspace.jsx'), /training-center-intro\.mp4/);
});

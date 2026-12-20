import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('舊版中文 A1 教學影音檔不在 repo 裡（新版講解影片由管理者本機放入 unit01–unit23.mp4）', () => {
  for (const file of ['mandarin-a1-unit-1.mp4', 'mandarin-a1-unit-1.mp3']) assert.equal(existsSync(new URL(`../public/videos/${file}`, import.meta.url)), false, file);
});

test('學習頁有單元講解影片播放器，路徑依單元順序', async () => {
  const component = await read('src/components/HrWorkerLearning.jsx');
  assert.match(component, /<HrUnitVideo key=\{unit\.id\} src=\{unitVideoSrc\(index, isMandarinA1Course\)\}/);
  assert.doesNotMatch(component, /\/videos\/mandarin-a1-unit|filipinoUnitMediaUrls/);
});

test('中文 A1 課程頁有「內容之後可能整改」的說明，單元清單與單元內容都會顯示，且有英文與菲律賓語', async () => {
  const component = await read('src/components/HrWorkerLearning.jsx');
  assert.match(component, /課程說明：這門中文 A1 課程的內容仍在持續調整，單元內容與講解影片之後可能會修改或重新製作/);
  assert.match(component, /About this course: the Mandarin A1 course is still being refined/);
  assert.match(component, /Paalala: Patuloy pang inaayos ang kursong Mandarin A1/);
  assert.equal((component.match(/\{courseNotice\}/g) || []).length, 2, '清單頁與單元頁各顯示一次');
  assert.match(component, /const courseNotice = isMandarinA1Course &&/);
});

test('訓練中心介紹影片（不是課程影片）仍然保留', async () => {
  assert.equal(existsSync(new URL('../public/videos/training-center-intro.mp4', import.meta.url)), true);
  assert.match(await read('src/components/HrTrainingCenterWorkspace.jsx'), /training-center-intro\.mp4/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Mandarin A1 learning player only offers Filipino-narrated lesson videos', async () => {
  const component = await readFile('src/components/HrWorkerLearning.jsx', 'utf8');
  // 媒體路徑依單元序號產生（Unit 1 → mandarin-a1-unit-1-fil.*）。
  assert.match(component, /mandarin-a1-unit-\$\{position\}-fil\.mp4/);
  assert.match(component, /mandarin-a1-unit-\$\{position\}-fil\.mp3/);
  assert.match(component, /mandarin-a1-unit-\$\{position\}-fil\.vtt/);
  assert.match(component, /filipinoUnitMediaUrls\(videoUnitPosition\)/);
  // 總複習排在最後，仍播原本的 20 號影片；補充單元沒有影片。
  assert.match(component, /unit\.category === '複習'\) return A1_REVIEW_VIDEO/);
  assert.match(component, /const A1_REVIEW_VIDEO = 20;/);
  // 中文旁白影片已從網站移除（檔案仍保留在 public/videos）。
  assert.doesNotMatch(component, /mandarin-a1-unit-\$\{position\}\.mp4/);
  assert.doesNotMatch(component, /\/videos\/mandarin-a1-unit-1\.mp4/);
  assert.doesNotMatch(component, /中文旁白/);
  assert.doesNotMatch(component, /setUnitVideoLanguage/);
});

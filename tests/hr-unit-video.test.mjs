import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unitVideoSrc, UNIT_VIDEO_COUNT } from '../src/lib/hr-unit-video.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('單元講解影片路徑：依單元順序對應 unit01–unit23', () => {
  assert.equal(UNIT_VIDEO_COUNT, 23);
  assert.equal(unitVideoSrc(0, true), '/videos/unit01.mp4');
  assert.equal(unitVideoSrc(8, true), '/videos/unit09.mp4');
  assert.equal(unitVideoSrc(22, true), '/videos/unit23.mp4');
});

test('非中文 A1 課程或超出範圍不顯示播放器', () => {
  assert.equal(unitVideoSrc(0, false), null);
  assert.equal(unitVideoSrc(23, true), null);
  assert.equal(unitVideoSrc(-1, true), null);
  assert.equal(unitVideoSrc(undefined, true), null);
});

test('單元頁掛播放器，影片不存在時自動隱藏', async () => {
  const page = await read('../src/components/HrWorkerLearning.jsx');
  assert.match(page, /<HrUnitVideo key=\{unit\.id\} onPlay=\{\(\) => reportActivity\(unit\.id, 'video'\)\} src=\{unitVideoSrc\(index, isMandarinA1Course\)\}/);
  const player = await read('../src/components/HrUnitVideo.jsx');
  assert.match(player, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(player, /if \(!src \|\| failed\) return null;/);
  assert.match(player, /controls/);
  assert.match(player, /playsInline/);
});

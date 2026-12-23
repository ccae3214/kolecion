import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('催簽結果訊息捲入畫面、按鈕顯示傳送中', async () => {
  const src = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(src, /messageRef\.current\?\.scrollIntoView/);
  assert.match(src, /ref=\{messageRef\}/);
  assert.match(src, /傳送中…/);
});

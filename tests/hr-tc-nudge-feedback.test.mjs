import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('訓練中心操作訊息用浮動 toast、催簽按鈕顯示傳送中', async () => {
  const src = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/components/HrTrainingCenterWorkspace.module.css', import.meta.url), 'utf8');
  // 不再放頁面最上方、也不自動捲動把人捲離操作位置
  assert.doesNotMatch(src, /messageRef/);
  assert.match(src, /tc\.tcToast/);
  assert.match(src, /setTimeout\(\(\) => setMessage\(null\), 6000\)/);
  assert.match(css, /\.tcToast \{ position: fixed;/);
  assert.match(src, /傳送中…/);
});

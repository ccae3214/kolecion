import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// PR #257 移除 LINE 推播時，hr-call-notify-store.js 的 import 被刪掉 normalizeLanguage
// 但 saveSubscription 還在用，導致訂閱推播時 ReferenceError、API 回 503「無法完成，請稍後再試。」
// 同檔案 notifyCall 的 deps 也殘留已刪除的 pushLine。
test('push subscription store imports every identifier it uses', async () => {
  const source = await readFile(new URL('../src/lib/hr-call-notify-store.js', import.meta.url), 'utf8');
  const importBlock = /import \{([^}]*)\} from '\.\/hr-call-notify-core\.js';/.exec(source)?.[1] || '';
  assert.match(importBlock, /\bnormalizeLanguage\b/, 'saveSubscription uses normalizeLanguage, it must be imported');
  assert.doesNotMatch(source, /\bpushLine\b/, 'LINE push was removed in PR #257, no leftover reference');
});

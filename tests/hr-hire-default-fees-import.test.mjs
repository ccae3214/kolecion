import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// 錄用人選（passed）時會自動建立預設費用；route.js 曾經只呼叫 ensureDefaultCaseFeesForCase 卻沒有 import，
// 結果每次錄用都 ReferenceError、回 500「更新失敗」。這裡確認用到的函式都有 import。
test('route.js 呼叫 ensureDefaultCaseFeesForCase 時一定有 import', async () => {
  const route = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
  assert.match(route, /await ensureDefaultCaseFeesForCase\(client, caseId, actor\)/);
  assert.match(route, /import \{[^}]*ensureDefaultCaseFeesForCase[^}]*\} from '@\/lib\/hr-case-fees-store'/);
});

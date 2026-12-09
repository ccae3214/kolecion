import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/HrOrderAssist.jsx', import.meta.url), 'utf8');

test('代雇主處理進度直接展開，不用再點開收合區塊', () => {
  assert.ok(!/<details|<summary/.test(source), '不可再用 details／summary 收合');
});

test('可挑選時自動載入工作者，不再需要按「載入」按鈕', () => {
  assert.match(source, /useEffect\(/);
  assert.match(source, /\/api\/hr\/order-assist\?orderId=/);
  assert.ok(!/copy\.load\b/.test(source), '不可再有手動載入按鈕');
});

test('中英文文案成對，且包含新增的載入中與重新載入', () => {
  for (const key of ['loading:', 'retry:']) {
    assert.equal(source.split(key).length - 1, 2, `${key} 需要中文與英文各一份`);
  }
});

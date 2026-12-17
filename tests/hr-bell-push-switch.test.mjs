import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 回歸：鈴鐺裡沒有任何提醒時，手機推播開關曾經跟著消失，使用者找不到開關。
test('鈴鐺的手機推播開關不受「有沒有提醒」影響，一律顯示', async () => {
  const source = await read('../src/components/HrReminders.jsx');
  assert.equal((source.match(/<HrCallNotify \/>/g) || []).length, 1, '開關只定義一次');
  const body = source.slice(source.indexOf('const body = <>'), source.indexOf('</>;', source.indexOf('const body = <>')));
  assert.ok(!body.includes('HrCallNotify') && !body.includes('pushRow'), '開關不能放在「有提醒才顯示」的內容裡');
  const popover = source.slice(source.indexOf('className={styles.popover}'));
  assert.ok(popover.indexOf('{pushRow}') > 0 && popover.indexOf('{pushRow}') < popover.indexOf('shownCount === 0 ?'), '鈴鐺視窗先放開關，再判斷有沒有提醒');
  assert.ok(source.includes("{pushRow}\n    {body}"), '一般提醒面板（有提醒才出現）也保留開關');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

// 雇主開「家庭幫傭」的需求單時，不可以挑到「農工」等其他職類的工作者：
// 雇主挑選、代雇主挑選的清單本來就依職類過濾，菲律賓仲介「推薦工作者」這條路徑也要一致。
test('菲律賓仲介推薦工作者：伺服器端要求工作意向與需求單職類相同', async () => {
  const source = await read('src/app/api/hr/_post/job-orders.js');
  const recommend = source.slice(source.indexOf('export const recommendCandidate'), source.indexOf('export const employerPickCandidate'));
  assert.match(recommend, /INSERT INTO hr_job_order_candidates[\s\S]*?w\.job_preference=o\.job_type/);
});
test('雇主直接挑選與代挑清單仍依職類過濾', async () => {
  assert.match(await read('src/app/api/hr/_post/job-orders.js'), /w\.status='active' AND w\.job_preference=\$2/);
  assert.match(await read('src/app/api/hr/order-assist/route.js'), /w\.status='active' AND w\.job_preference=\$2/);
});
test('推薦下拉選單只列出職類相符的工作者，沒有人選時顯示對應提示（含英文）', async () => {
  const portal = await read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /const eligibleWorkers=data\.workers\.filter\([^;]*w\.job_preference===order\.job_type/);
  const hint = '目前沒有與此需求單職類相符、尚未建立案件的可用工作者。';
  assert.ok(portal.includes(hint));
  const dictionary = await read('src/lib/hr-translations.jsx');
  const entry = dictionary.match(new RegExp(`'${hint}': '([^']+)'`));
  assert.ok(entry, '提示沒有英文翻譯');
  assert.ok(!/[㐀-鿿]/.test(entry[1]));
});

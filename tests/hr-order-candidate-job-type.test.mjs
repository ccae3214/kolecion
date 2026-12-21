import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { jobTypeMatchSql, pickableWorkerJobTypes, workerJobTypeMatchesOrder } from '../src/lib/hr-job-type-match.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

// 挑人階段：「家庭看護」與「家庭幫傭」可互挑，其他職類（農工、工廠技術工、機構看護工）只能挑同職類。
// 到台灣後不能轉換職類，案件職類以需求單為準。
test('家庭看護與家庭幫傭可互挑，其他職類只能挑同職類', () => {
  assert.deepEqual(pickableWorkerJobTypes('家庭幫傭'), ['家庭看護', '家庭幫傭']);
  assert.deepEqual(pickableWorkerJobTypes('家庭看護'), ['家庭看護', '家庭幫傭']);
  assert.deepEqual(pickableWorkerJobTypes('農工'), ['農工']);
  assert.deepEqual(pickableWorkerJobTypes('機構看護工'), ['機構看護工']);
  assert.deepEqual(pickableWorkerJobTypes(''), []);
  for (const [worker, order, expected] of [
    ['家庭幫傭', '家庭看護', true], ['家庭看護', '家庭幫傭', true], ['家庭幫傭', '家庭幫傭', true],
    ['農工', '家庭幫傭', false], ['家庭幫傭', '農工', false], ['機構看護工', '家庭看護', false], ['家庭看護', '機構看護工', false],
    ['工廠技術工', '農工', false], ['農工', '農工', true], ['', '家庭幫傭', false], [null, '家庭看護', false],
  ]) assert.equal(workerJobTypeMatchesOrder(worker, order), expected, `${worker} → ${order}`);
});
test('回傳的陣列是複本，呼叫端改動不會影響共用清單', () => {
  pickableWorkerJobTypes('家庭幫傭').push('農工');
  assert.deepEqual(pickableWorkerJobTypes('家庭看護'), ['家庭看護', '家庭幫傭']);
});
test('SQL 版比對：同職類，或兩邊都屬於家庭看護／家庭幫傭', () => {
  assert.equal(jobTypeMatchSql('w.job_preference', 'o.job_type'),
    "(w.job_preference=o.job_type OR (w.job_preference IN ('家庭看護','家庭幫傭') AND o.job_type IN ('家庭看護','家庭幫傭')))");
});

test('伺服器端四條挑人路徑都用同一套職類比對', async () => {
  const orders = await read('src/app/api/hr/_post/job-orders.js');
  const recommend = orders.slice(orders.indexOf('export const recommendCandidate'), orders.indexOf('export const employerPickCandidate'));
  assert.match(recommend, /INSERT INTO hr_job_order_candidates[\s\S]*?\$\{jobTypeMatchSql\('w\.job_preference','o\.job_type'\)\}/);
  assert.match(orders, /w\.status='active' AND w\.job_preference=ANY\(\$2::text\[\]\)[\s\S]*?\[workerId,pickableWorkerJobTypes\(orderItem\.job_type\)\]/);
  const assist = await read('src/app/api/hr/order-assist/route.js');
  assert.match(assist, /w\.status='active' AND w\.job_preference=ANY\(\$2::text\[\]\)/);
  assert.match(assist, /pickableWorkerJobTypes\(order\.job_type\)/);
  const photo = await read('src/app/api/hr/workers/[id]/resume-photo/route.js');
  assert.match(photo, /\$\{jobTypeMatchSql\('available\.job_preference','o\.job_type'\)\}/);
  for (const source of [orders, assist, photo]) assert.ok(!/job_preference=o\.job_type|job_preference=\$2\b(?!::)/.test(source), '不該再有嚴格相等的職類比對');
});
test('畫面的兩個挑選清單用同一套比對；沒有人選的提示有英文翻譯', async () => {
  const portal = await read('src/components/HrMemberPortal.jsx');
  const tabs = await read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(portal, /workerJobTypeMatchesOrder\(worker\.job_preference,order\.job_type\)/);
  assert.match(tabs, /workerJobTypeMatchesOrder\(worker\.job_preference, order\.job_type\)/);
  assert.ok(!/job_preference===order\.job_type/.test(portal + tabs));
  const hint = '目前沒有與此需求單職類相符、尚未建立案件的可用工作者。';
  assert.ok(tabs.includes(hint));
  const dictionary = await read('src/lib/hr-translations.jsx');
  const entry = dictionary.match(new RegExp(`'${hint}': '([^']+)'`));
  assert.ok(entry, '提示沒有英文翻譯');
  assert.ok(!/[㐀-鿿]/.test(entry[1]));
});

import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';
import { translateChatSystemPattern } from '../src/lib/hr-translations-chat.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(new URL(dir, import.meta.url), { withFileTypes: true })) {
    const path = `${dir}${entry.name}`;
    if (entry.isDirectory()) out.push(...await sourceFiles(`${path}/`));
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

test('用語統一：畫面與訊息一律用「指定人選」，不再出現「推薦」，英文用 designate', async () => {
  for (const file of await sourceFiles('../src/')) {
    const text = await read(file);
    assert.ok(!text.includes('推薦'), `${file} 還有「推薦」，請改成「指定」`);
  }
  const dictionary = await read('../src/lib/hr-translations.jsx');
  assert.ok(dictionary.includes('"指定人選"') || dictionary.includes("'指定人選'") || dictionary.includes('指定人選'));
  assert.ok(!/Recommend(?:ation)?s? /i.test(await read('../src/components/HrRecommendationHistory.jsx')), '指定歷史的英文不要再用 recommend');
});

test('菲律賓仲介撤回指定後可以再指定；不能蓋掉雇主或管理員的撤回', async () => {
  const jobOrders = await read('../src/app/api/hr/_post/job-orders.js');
  assert.match(jobOrders, /status='proposed',interview_at=NULL,proposed_by=CASE WHEN hr_job_order_candidates\.status='rejected'/);
  assert.match(jobOrders, /position\(\$6 IN COALESCE\(hr_job_order_candidates\.notes,''\)\)>0/, '只有帶著「仲介撤回」標記的才能再指定（雇主撤回的標記不同）');
  assert.match(jobOrders, /\[routeId,workerId,clean\(body\.notes,2000\),principal\.agency_id,principal\.id,WITHDRAWAL_MARKER\]/);
  assert.match(await read('../src/app/api/hr/order-assist/route.js'), /jc\.notes LIKE '%\[agency-withdrawal\]%'/, '可挑選清單要把仲介撤回的人選放回來');
});

test('系統管理者用自己的名義指定與撤回：備註、聊天室通知、畫面文字（中英菲）', async () => {
  const jobOrders = await read('../src/app/api/hr/_post/job-orders.js');
  assert.match(jobOrders, /principal\.role==='admin'\?'由系統管理者指定':'代雇主挑選'/);
  assert.match(jobOrders, /系統管理者已將工作者 \$\{worker\.rows\[0\]\.name\} 指定到需求單 #\$\{orderId\}/);
  assert.match(await read('../src/lib/hr-order-retract.js'), /系統管理者已撤回需求單 #\$\{item\.job_order_id\} 的人選 \$\{item\.worker_name\}（雇主 \$\{item\.employer_name\}）/);

  assert.equal(translateChatSystemPattern('系統管理者已將工作者 Maria Santos 指定到需求單 #5（雇主 測試雇主，家庭幫傭）。請台灣仲介與菲律賓仲介聯繫安排後續面試。'),
    'A system administrator designated worker Maria Santos (家庭幫傭) for job order #5 (employer 測試雇主). The Taiwan and Philippines agencies should get in touch to arrange the next interview.');
  assert.equal(translateChatSystemPattern('系統管理者已撤回需求單 #5 的人選 Maria Santos（雇主 測試雇主）。'),
    'A system administrator withdrew candidate Maria Santos from job order #5 (employer 測試雇主).');
  // 雇主與台灣仲介的舊句型不變
  assert.match(translateChatSystemPattern('台灣仲介代雇主 A 已從需求單 #5 挑選工作者 B（家庭幫傭）。請台灣仲介與菲律賓仲介聯繫安排後續面試。'), /^The Taiwan agency, on behalf of employer A, selected worker B/);

  const assist = await read('../src/components/HrOrderAssist.jsx');
  assert.match(assist, /asAdmin = false/);
  assert.match(assist, /pick: '指定工作者'/);
  assert.match(assist, /pick: 'Designate a worker'/);
  assert.match(await read('../src/components/HrManagement.jsx'), /onChanged=\{onChanged\} asAdmin\/>/, '管理端的需求單處理才套用管理者文字');
  for (const english of ['Designate candidates and manage progress', 'Designate a worker', 'Designate candidate', 'Candidate designated.', 'Candidate withdrawn. The worker can be designated again.']) {
    assert.ok(TL_DICTIONARY[english], `缺菲律賓語：${english}`);
  }
});

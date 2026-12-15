import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('機構資料與機構紀錄元件可指定仲介（系統管理者用 agencyId），不指定時維持原本行為', async () => {
  const profile = await read('../src/components/HrAgencyProfile.jsx');
  assert.match(profile, /export default function HrAgencyProfile\(\{ onSaved, agencyId = null \}\)/);
  assert.match(profile, /agency-profile\$\{agencyId \? `\?agencyId=\$\{encodeURIComponent\(agencyId\)\}` : ''\}/);
  assert.match(profile, /JSON\.stringify\(agencyId \? \{ \.\.\.form, agencyId \} : form\)/);
  assert.match(profile, /if \(agencyId\) body\.set\('agencyId', String\(agencyId\)\)/);
  assert.match(profile, /\[lang, agencyId\]/, '換仲介要重新讀取');

  const records = await read('../src/components/HrAgencyRecords.jsx');
  assert.match(records, /HrAgencyRecords\(\{ employers = \[\], jobOrders = \[\], cases = \[\], agencyId = null \}\)/);
  assert.match(records, /agency-records\$\{agencyId \? `\?agencyId=\$\{encodeURIComponent\(agencyId\)\}` : ''\}/);
  assert.match(records, /\.\.\.\(agencyId \? \{ agencyId \} : \{\}\), kind: form\.kind/);
});

test('管理端仲介詳情：機構資料與證照；台灣仲介才有機構紀錄，且雇主／需求單／案件限該仲介', async () => {
  const directory = await read('../src/components/HrAgencyDirectory.jsx');
  assert.match(directory, /<HrAgencyProfile key=\{`profile-\$\{selected\.id\}`\} agencyId=\{selected\.id\} \/>/);
  assert.match(directory, /selected\.agency_type === 'taiwan' && <button[\s\S]*?>機構紀錄<\/button>/);
  assert.match(directory, /tool === 'records' && selected\.agency_type === 'taiwan'/);
  assert.match(directory, /const isAdmin = data\.role === 'admin'/);
  assert.equal((directory.match(/\{isAdmin && /g) || []).length, 3, '按鈕與兩個面板都只給系統管理者');
  assert.match(directory, /Number\(item\.agency_id\) === Number\(selected\.id\)/, '只列出該仲介的雇主');
  assert.match(directory, /agencyId=\{selected\.id\}/);
});

test('管理端工作者列表：只有系統管理員看得到「活動紀錄」與「打包下載已核准文件」', async () => {
  const admin = await read('../src/components/HrManagement.jsx');
  assert.match(admin, /showLog=\{data\.role==='admin'\?setLogWorker:undefined\}/);
  assert.match(admin, /const toolButtons=row=>showLog&&<>/, '沒有 showLog（非管理員）就不顯示');
  assert.equal((admin.match(/\{toolButtons\(row\)\}/g) || []).length, 2, '桌面表格與手機清單各一個');
  assert.match(admin, /<HrWorkerDocumentsZipLink workerId=\{row\.id\}/);
  assert.match(admin, /<HrWorkerActivityLog workerId=\{worker\.id\}\/>/);
  assert.match(admin, /event\.key==='Escape'\)close\(\)/, '活動紀錄視窗可用 Esc 關閉');
});

test('新增的畫面文字都有英文與菲律賓語', async () => {
  const dictionary = await read('../src/lib/hr-translations.jsx');
  assert.ok(dictionary.includes('"機構資料與證照": "Agency profile and certificates"'));
  assert.ok(dictionary.includes('"機構紀錄": "Agency records"'));
  assert.ok(dictionary.includes('"活動紀錄": "Activity log"') || dictionary.includes("'活動紀錄': 'Activity log'"));
  for (const english of ['Agency profile and certificates', 'Agency records', 'Activity log']) assert.ok(TL_DICTIONARY[english], `缺菲律賓語：${english}`);
});

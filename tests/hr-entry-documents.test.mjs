import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WORKER_DOCUMENT_KEYS, WORKER_DOCUMENT_TYPES } from '../src/lib/hr-requirements.js';
import { ENTRY_DOCUMENT_ITEMS, entryDocumentChecklist, entryDocumentsManifest } from '../src/lib/hr-entry-documents.js';

test('外國人入國工作費用及工資切結書是必要文件', () => {
  const type = WORKER_DOCUMENT_TYPES.find(item => item.key === 'wage_affidavit');
  assert.equal(type.name, '外國人入國工作費用及工資切結書');
  assert.equal(type.required, true);
  assert.equal(WORKER_DOCUMENT_KEYS['外國人入國工作費用及工資切結書'], 'wage_affidavit');
});

test('入境文件清單六項與缺件標示', () => {
  assert.deepEqual(ENTRY_DOCUMENT_ITEMS.map(item => item.key), ['passport_new', 'visa', 'oec', 'photos', 'wage_affidavit']);
  const docs = [
    { id: 1, type_key: 'passport_new', name: '新護照', status: 'approved', applicable: true },
    { id: 2, type_key: 'visa', name: '簽證 Visa', status: 'submitted', applicable: true },
  ];
  const checklist = entryDocumentChecklist(docs, '');
  assert.equal(checklist.items[0].ready, true);
  assert.equal(checklist.items[1].ready, false);
  assert.ok(checklist.missing.some(text => text.includes('簽證')));
  assert.ok(checklist.missing.some(text => text.includes('台灣SIM卡號碼')));
  const manifest = entryDocumentsManifest('Santos / Maria', checklist);
  assert.match(manifest, /缺件/);
  const full = entryDocumentChecklist(ENTRY_DOCUMENT_ITEMS.map((item, i) => ({ id: i, type_key: item.key, name: item.documentName, status: 'approved', applicable: true })), '0912-345-678');
  assert.deepEqual(full.missing, []);
});

test('入境文件下載入口與 SIM 欄位接線', () => {
  const route = readFileSync(new URL('../src/app/api/hr/workers/[id]/entry-documents-zip/route.js', import.meta.url), 'utf8');
  assert.match(route, /entryDocumentChecklist/);
  assert.match(route, /下載工作者入境文件/);
  const progress = readFileSync(new URL('../src/components/HrWorkerProgress.jsx', import.meta.url), 'utf8');
  assert.match(progress, /variant="entry"/);
  assert.match(progress, /taiwanSimNumber/);
  const schema = readFileSync(new URL('../src/lib/hr-schema.js', import.meta.url), 'utf8');
  assert.match(schema, /taiwan_sim_number/);
});

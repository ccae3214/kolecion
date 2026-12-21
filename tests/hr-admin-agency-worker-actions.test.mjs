import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const jsx = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.jsx', import.meta.url), 'utf8');
const tabs = await readFile(new URL('../src/components/HrAgencyWorkspaceTabs.jsx', import.meta.url), 'utf8');
test('仲介工作區工作者功能都有接上', () => {
  assert.doesNotMatch(jsx, /onProfile=\{\(\) => \{\}\}|onProgress=\{\(\) => \{\}\}|onResume=\{\(\) => \{\}\}/);
  assert.doesNotMatch(jsx, /agency-worker-active|type=agency-worker/);
  // 工作者列表在共用分頁元件，管理員版把 openWorker／downloadResume 等 handler 傳進去。
  assert.match(tabs, /onProfile=\{handlers\.openWorkerProfile\} onProgress=\{handlers\.openWorkerProgress\} onResume=\{handlers\.downloadResume\}/);
  assert.match(tabs, /onToggle=\{handlers\.toggleWorker\} onDelete=\{handlers\.deleteWorker\}/);
  assert.match(jsx, /openWorkerProfile: openWorker/);
  assert.match(jsx, /openWorkerProgress: openWorker/);
  assert.match(jsx, /downloadResume,/);
  assert.match(jsx, /workerEditorOpen &&/);
  assert.match(jsx, /editingEmployer &&/);
});

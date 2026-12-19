import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const jsx = await readFile(new URL('../src/components/HrAdminAgencyWorkspace.jsx', import.meta.url), 'utf8');
test('仲介工作區工作者功能都有接上', () => {
  assert.doesNotMatch(jsx, /onProfile=\{\(\) => \{\}\}|onProgress=\{\(\) => \{\}\}|onResume=\{\(\) => \{\}\}/);
  assert.doesNotMatch(jsx, /agency-worker-active|type=agency-worker/);
  assert.match(jsx, /onProfile=\{openWorker\} onProgress=\{openWorker\} onResume=\{downloadResume\}/);
  assert.match(jsx, /onToggle=\{toggleWorker\} onDelete=\{deleteWorker\}/);
  assert.match(jsx, /workerEditorOpen &&/);
  assert.match(jsx, /editingEmployer &&/);
});

import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import {
  AGENCY_CERTIFICATION_STATUSES, CASE_STAGE_LABELS, CASE_STAGES, DOCUMENT_STATUS_LABELS,
  MEDICAL_STATUSES, MEDICAL_STATUS_OPTIONS, STATUS_LABELS, TRAINING_STATUSES,
  TRAINING_STATUS_OPTIONS, WORKER_CERTIFICATION_STATUSES, caseStageLabel,
} from '../src/lib/hr-statuses.js';
import { MEDICAL_STATUSES as FLOW_MEDICAL, TRAINING_STATUSES as FLOW_TRAINING } from '../src/lib/hr-case-flow.js';
import { CASE_STAGE_LABELS as PROGRESS_STAGE_LABELS, MEDICAL_STATUSES as PROGRESS_MEDICAL } from '../src/lib/hr-worker-progress.js';
import { CASE_STAGES as LEGACY_STAGES, caseStageLabel as legacyLabel } from '../src/lib/hr-case-stage-labels.js';

// 第一性審查第 10 項：狀態／階段定義單一事實來源（hr-statuses.js）。
test('舊模組 re-export 與單一來源是同一份', () => {
  assert.equal(FLOW_MEDICAL, MEDICAL_STATUSES);
  assert.equal(FLOW_TRAINING, TRAINING_STATUSES);
  assert.equal(PROGRESS_MEDICAL, MEDICAL_STATUSES);
  assert.equal(PROGRESS_STAGE_LABELS, CASE_STAGE_LABELS);
  assert.equal(LEGACY_STAGES, CASE_STAGES);
  assert.equal(legacyLabel('intake'), caseStageLabel('intake'));
  assert.deepEqual(MEDICAL_STATUS_OPTIONS.map(([v]) => v), MEDICAL_STATUSES);
  assert.deepEqual(TRAINING_STATUS_OPTIONS.map(([, l]) => l), TRAINING_STATUSES.map(v => STATUS_LABELS.training[v]));
  assert.ok(Object.keys(DOCUMENT_STATUS_LABELS).length === 4);
  // 同名不同義已拆開，兩組值不重疊
  assert.ok(!AGENCY_CERTIFICATION_STATUSES.some(v => WORKER_CERTIFICATION_STATUSES.includes(v)));
});

test('src 內不得再 inline 複製文件狀態標籤 map', async () => {
  const dirs = ['../src/components/', '../src/lib/', '../src/app/'];
  const offenders = [];
  for (const dir of dirs) {
    const base = new URL(dir, import.meta.url);
    const walk = async url => {
      for (const entry of await readdir(url, { withFileTypes: true })) {
        const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), url);
        if (entry.isDirectory()) await walk(child);
        else if (/\.(js|jsx)$/.test(entry.name)) {
          const source = await readFile(child, 'utf8');
          if (/missing:\s*'待收件'/.test(source) && !child.pathname.endsWith('hr-statuses.js')) offenders.push(child.pathname);
        }
      }
    };
    await walk(base);
  }
  assert.deepEqual(offenders, []);
});

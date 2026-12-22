import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// 第二輪 1-13 整合去重：同意書催簽與發證推播各只留一套，
// 批次發證遇到證據警告不靜默繞過（彙總跳過、確認後帶旗標重送）。
test('整合去重：同意書定義統一、發證推播與批次入口單一', async () => {
  const [route, workspace, notices, nudge] = await Promise.all([
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
    read('../src/lib/hr-member-notices.js'),
    read('../src/lib/hr-tc-nudge.js'),
  ]);
  // consent_signed 一律以目前表單版本為準，不再有未過濾 form 的定義。
  assert.doesNotMatch(route, /EXISTS\(SELECT 1 FROM hr_worker_consents c WHERE c\.worker_id=e\.worker_id\) AS consent_signed/);
  assert.match(route, /AS consent_signed_at/);
  // 催促 kind 單一清單含 consent 與 documents。
  assert.match(nudge, /NUDGE_KINDS = \['lagging', 'tuition', 'consent', 'documents'\]/);
  // 發證推播只留 notifyCompletionCertificateIssued 一套。
  assert.match(notices, /export async function notifyCompletionCertificateIssued/);
  assert.doesNotMatch(notices, /notifyTcCompletionCertificate/);
  assert.equal((route.match(/notifyCompletionCertificateIssued\(\{/g) || []).length, 1, '單發與批次共用同一推播點');
  // 批次發證單一實作，兩個 resource 名稱都導向它。
  assert.equal((route.match(/async function issueCompletionCertificatesForClass/g) || []).length, 1);
  assert.doesNotMatch(route, /bulkIssueCompletionCertificates/);
  assert.match(route, /resource === 'completion-certificates-batch' \|\| resource === 'completion-certificates-bulk'/);
  assert.doesNotMatch(workspace, /bulkIssueCertificates/);
});

test('整合：批次發證證據警告彙總跳過、確認後才發；資格讀個人紀錄', async () => {
  const [route, workspace] = await Promise.all([
    read('../src/app/api/hr/training-center/route.js'),
    read('../src/components/HrTrainingCenterWorkspace.jsx'),
  ]);
  // 資格改讀個人紀錄，不再讀批次舊證據（API 與 UI 同口徑）。
  assert.match(route, /recordObtained: row\.record_obtained/);
  assert.doesNotMatch(route, /batchIssued:/);
  assert.match(workspace, /recordObtained: recordObtainedFor\(cls, item\.worker_id\)/);
  assert.doesNotMatch(workspace, /batchIssuedFor/);
  // 單發警告 409；批次彙總 warningStudents，確認帶 confirmEvidenceWarning 重送。
  assert.match(route, /code: 'evidence_warning'/);
  assert.match(route, /warningStudents\.push/);
  assert.match(route, /warningSkipped: warningStudents\.length/);
  assert.match(route, /confirmEvidenceWarning: body\.confirmEvidenceWarning === true/);
  assert.match(workspace, /result\.warningSkipped/);
  assert.match(workspace, /confirmEvidenceWarning: true/);
});

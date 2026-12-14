import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('履歷 PDF 產生函式只有一份（共用模組），會員工作區與管理端都從那裡匯入', async () => {
  const shared = await read('../src/lib/hr-resume-pdf-client.js');
  const portal = await read('../src/components/HrMemberPortal.jsx');
  const admin = await read('../src/components/HrManagement.jsx');
  assert.match(shared, /export async function createWorkerResumePdf\(/);
  assert.match(shared, /export async function downloadWorkerResumePdf\(/);
  assert.doesNotMatch(portal, /async function createWorkerResumePdf\(/, '會員工作區不再自己定義一份');
  assert.match(portal, /from '@\/lib\/hr-resume-pdf-client'/);
  assert.match(portal, /downloadWorkerResumePdf\(worker,lang\)/);
  assert.match(admin, /import \{ downloadWorkerResumePdf \} from '@\/lib\/hr-resume-pdf-client'/);
});

test('下載會向伺服器取履歷照片（權限由 resume-photo API 檢查，系統管理員可讀所有工作者）', async () => {
  const shared = await read('../src/lib/hr-resume-pdf-client.js');
  assert.match(shared, /\/api\/hr\/workers\/\$\{worker\.id\}\/resume-photo/);
  const photoRoute = await read('../src/app/api/hr/workers/[id]/resume-photo/route.js');
  assert.match(photoRoute, /\$2::text='admin'/, '系統管理員可以讀取任何工作者的履歷照片');
});

test('管理端：只有系統管理員看得到下載按鈕（工作者列表與履歷視窗），且下載中不能重複點', async () => {
  const admin = await read('../src/components/HrManagement.jsx');
  assert.match(admin, /download=\{data\.role==='admin'\?downloadResume:undefined\}/);
  assert.match(admin, /const downloadButton=row=>download&&<button/, '沒有 download 屬性（非管理員）就不顯示按鈕');
  assert.equal((admin.match(/\{downloadButton\(row\)\}/g) || []).length, 2, '桌面表格與手機清單各一個');
  assert.match(admin, /disabled=\{downloadingId!=null\}/);
  assert.match(admin, /disabled=\{downloading\} onClick=\{\(\)=>void downloadPdf\(\)\}/, '履歷視窗也有下載按鈕');
  assert.match(admin, /setMessage\(\{ type: 'error', text: error\.message \|\| '履歷 PDF 產生失敗。' \}\)/, '失敗要顯示錯誤，不可默默失敗');
});

test('下載按鈕文字有英文：下載履歷 PDF、履歷 PDF 產生失敗', async () => {
  const dictionary = await read('../src/lib/hr-translations.jsx');
  assert.ok(dictionary.includes("'下載履歷 PDF': 'Download resume PDF'"));
  assert.ok((await read('../src/lib/hr-translations-worker-messages.js')).includes("'履歷 PDF 產生失敗。': 'Could not create the resume PDF.'"));
});

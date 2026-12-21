import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { presentCaseContext } from '../src/lib/hr-chat-case-context.js';
import { tlText } from '../src/lib/language.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

const caseRow = {
  case_number: 'C-2026-001', worker_name: 'Maria', employer_name: '雇主甲',
  status: 'open', stage: 'documents', job_type: '看護', expected_start_date: '2027-01-15',
};

test('案件上下文：進度算完成數與下一步，隱藏的台灣仲介程序不出現', () => {
  const context = presentCaseContext({
    caseRow,
    steps: [
      { step_key: 'passport', label: '護照', started_on: '2026-12-01', completed_on: '2026-12-05' },
      // entry_notification 是暫時隱藏的台灣仲介程序（visibleSteps），聊天室也要跟案件頁一致不顯示。
      { step_key: 'entry_notification', label: '入國通報', started_on: null, completed_on: null },
      { step_key: 'visa', label: '簽證', started_on: '2026-12-20', completed_on: null },
      { step_key: 'actual_entry', label: '實際入境', started_on: null, completed_on: null },
    ],
    documents: [],
  });
  assert.equal(context.caseNumber, 'C-2026-001');
  assert.equal(context.expectedStartDate, '2027-01-15');
  assert.equal(context.progress.total, 3);
  assert.equal(context.progress.completed, 1);
  assert.equal(context.progress.nextStep.key, 'visa');
  assert.equal(context.progress.nextStep.startedOn, '2026-12-20');
});

test('案件上下文：文件依需動作排序、統計正確、不適用不列、退件才帶原因', () => {
  const context = presentCaseContext({
    caseRow,
    steps: [],
    documents: [
      { name: '護照', status: 'approved', required: true, applicable: true, review_reason: '舊原因' },
      { name: 'PSA 出生證明', status: 'returned', required: true, applicable: true, review_reason: '影像模糊' },
      { name: 'NBI', status: 'missing', required: true, applicable: true, review_reason: '' },
      { name: '體檢報告', status: 'submitted', required: false, applicable: true, review_reason: '' },
      { name: '不適用文件', status: 'missing', required: true, applicable: false, review_reason: '' },
    ],
  });
  assert.deepEqual(context.documents.items.map(doc => doc.status), ['returned', 'missing', 'submitted', 'approved']);
  assert.deepEqual(context.documents.summary, { total: 4, approved: 1, submitted: 1, returned: 1, missing: 1 });
  assert.equal(context.documents.items[0].reviewReason, '影像模糊');
  // 已核准文件不回傳舊的退件原因，避免誤導。
  assert.equal(context.documents.items[3].reviewReason, '');
  assert.equal(context.documents.items[2].required, false);
  assert.equal(presentCaseContext({ caseRow: null }), null);
});

test('案件上下文 API：沿用房間權限把關，非案件房 404，不進訊息輪詢', async () => {
  const route = await read('../src/app/api/hr/chat/route.js');
  const contextAt = route.indexOf("searchParams.get('caseContext')==='1'");
  assert.ok(contextAt > 0, '缺 caseContext 查詢');
  // 先 accessibleRoom 把關，才查案件資料：看不到這間房的人拿不到上下文。
  assert.ok(route.indexOf('accessibleRoom(query, Number(roomId),principal,session)') < contextAt);
  assert.ok(route.includes("if(room.room_type!=='case'||!room.case_id)return NextResponse.json({error:'此聊天室沒有連結的案件。'"));
  // 文件查工作者層級（hr_worker_documents.worker_id），進度查案件的申請程序。
  assert.ok(route.includes('FROM hr_worker_documents WHERE worker_id=$1'));
  assert.ok(route.includes('FROM hr_application_steps WHERE case_id=$1'));
  assert.ok(route.includes('presentCaseContext({caseRow,steps,documents})'));
});

test('聊天室案件入口：只有案件房標題可點，面板在房內展開，通話邏輯不動', async () => {
  const chat = await read('../src/components/HrChat.jsx');
  assert.ok(chat.includes("const isCaseRoom=selectedRoom?.roomType==='case';"));
  assert.ok(chat.includes('className={styles.caseTitleButton} onClick={()=>void toggleCasePanel()} aria-expanded={showCase}'));
  assert.ok(chat.includes('{showCase&&isCaseRoom&&<div className={styles.casePanel}'));
  // 點開才查，不跟著 8 秒訊息輪詢重查；切房收起面板。
  assert.ok(chat.includes('fetch(`/api/hr/chat?roomId=${roomId}&caseContext=1`'));
  assert.ok(chat.includes('setAssistantOpen(false);setShowCase(false);'));
  // 通話仍只發事件給 HrCallProvider，掛載與撥號邏輯未動。
  assert.ok(chat.includes("window.dispatchEvent(new CustomEvent('hr:start-call'"));
  const layout = await read('../src/app/hr/layout.jsx');
  assert.ok(layout.includes('HrCallProvider'));
});

test('案件面板三語：中英文案齊全，菲律賓語字典有對應', async () => {
  const chat = await read('../src/components/HrChat.jsx');
  for (const zh of ['案件資訊', '目前階段', '已退件', '待補', '審核中', '已核准']) assert.ok(chat.includes(zh), `缺中文 ${zh}`);
  for (const en of ['Case details', 'Stage', 'Returned', 'Missing', 'Pending review', 'Approved', 'Loading case details…', 'Could not load case details.', 'No documents yet.', 'Retry']) {
    assert.ok(chat.includes(`'${en}'`), `缺英文 ${en}`);
    assert.notEqual(tlText(en), en, `菲律賓語字典缺 ${en}`);
  }
});

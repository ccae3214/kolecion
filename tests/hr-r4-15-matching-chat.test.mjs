import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { matchRecommendation, sortByRecommendation } from '../src/lib/hr-match-recommend.js';
import { matchReasonTexts, matchScoreText } from '../src/lib/hr-match-reason-text.js';
import { validateBatchIds, validateBatchInterviews, summarizeBatchResults, batchResultRow } from '../src/lib/hr-batch-match.js';
import { parseChatHistoryParams, escapeLike, mergeChatMessages } from '../src/lib/hr-chat-history.js';
import { detectContentType, encryptFile, decryptFile, cleanFilename, documentKey } from '../src/lib/hr-file-crypto.js';
import { missedCallBody, recordMissedCall } from '../src/lib/hr-missed-call.js';
import { translateChatSystemMessage } from '../src/lib/hr-translations-chat.js';
import { CallHub } from '../src/lib/hr-call-signaling.js';
import { signTicket } from '../src/lib/hr-call-ticket.js';
import { picklistWorker } from '../src/lib/hr-payload-whitelist.js';

// ---- 配對媒合 ----
test('媒合分數：文件齊全＋已取證＋會中文最高分，理由代碼齊全', () => {
  const { score, reasons } = matchRecommendation({
    doc_total: 5, doc_approved: 5, training_status: 'certified',
    resume_profile: { languageOptions: '中文、英文' },
  });
  assert.equal(score, 100);
  assert.deepEqual(reasons.map(r => r.code), ['docs_complete', 'training_certified', 'language_chinese']);
});

test('媒合分數：缺資料給中性分不懲罰舊資料，退回文件有理由', () => {
  const unknown = matchRecommendation({});
  assert.ok(unknown.score > 20 && unknown.score < 60);
  assert.deepEqual(unknown.reasons.map(r => r.code), ['docs_unknown', 'training_unknown', 'language_unknown']);
  const returned = matchRecommendation({ doc_total: 4, doc_approved: 1, doc_returned: 2, training_status: 'in_progress', resume_profile: { languageOptions: 'English' } });
  assert.ok(returned.reasons.some(r => r.code === 'docs_returned' && r.count === 2));
  assert.ok(returned.reasons.some(r => r.code === 'language_english'));
});

test('媒合排序：分數高在前、不改原陣列；挑選白名單保留分數欄位但不放個資', () => {
  const workers = [
    { id: 1, name: 'B', doc_total: 5, doc_approved: 0, training_status: 'not_scheduled', resume_profile: {}, phone: '0912' },
    { id: 2, name: 'A', doc_total: 5, doc_approved: 5, training_status: 'completed', resume_profile: { languageOptions: '中文' } },
  ];
  const sorted = sortByRecommendation(workers);
  assert.deepEqual(sorted.map(w => w.id), [2, 1]);
  assert.deepEqual(workers.map(w => w.id), [1, 2]);
  const picked = picklistWorker(sorted[0]);
  assert.equal(picked.match_score, sorted[0].match_score);
  assert.ok(Array.isArray(picked.match_reasons));
  assert.equal(picked.phone, undefined);
});

test('媒合理由三語都有文字', () => {
  const worker = { match_score: 88, match_reasons: [{ code: 'docs_complete', approved: 5, total: 5 }, { code: 'training_certified' }, { code: 'language_chinese' }] };
  for (const lang of ['zh', 'en', 'tl']) {
    assert.ok(matchScoreText(worker, lang).includes('88'));
    assert.equal(matchReasonTexts(worker, lang).length, 3);
  }
});

// ---- 批次 ----
test('批次驗證：去重、空清單與超量擋下、面試同一人只取一筆', () => {
  assert.deepEqual(validateBatchIds([1, '2', 2, 0, -3, 'x']), { ids: [1, 2] });
  assert.ok(validateBatchIds([]).error);
  assert.ok(validateBatchIds(Array.from({ length: 51 }, (_, i) => i + 1)).error);
  const items = validateBatchInterviews([{ candidateId: 1, interviewAt: 'a' }, { candidateId: 1, interviewAt: 'b' }, { candidateId: 2, interviewAt: 'c' }]);
  assert.deepEqual(items.items, [{ candidateId: 1, interviewAt: 'a' }, { candidateId: 2, interviewAt: 'c' }]);
  assert.ok(validateBatchInterviews([]).error);
});

test('批次逐筆結果：成功與撞期 409 都回報，彙總正確', async () => {
  const ok = await batchResultRow(1, { status: 201, body: { id: 10 } });
  const conflict = await batchResultRow(2, { status: 409, body: { error: '這位工作者在此時間附近已有另一場面試，請改其他時間。' } });
  assert.equal(ok.ok, true);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.match(conflict.error, /已有另一場面試/);
  const summary = summarizeBatchResults([ok, conflict]);
  assert.equal(summary.succeeded, 1);
  assert.equal(summary.failed, 1);
});

// ---- 聊天歷史分頁＋搜尋 ----
test('歷史參數：預設最新頁、beforeId 翻舊頁、q 搜尋、壞編號擋下', () => {
  const params = obj => new URLSearchParams(obj);
  assert.deepEqual(parseChatHistoryParams(params({})), { mode: 'latest', beforeId: null, limit: 200 });
  assert.deepEqual(parseChatHistoryParams(params({ beforeId: '50', limit: '999' })), { mode: 'older', beforeId: 50, limit: 200 });
  assert.equal(parseChatHistoryParams(params({ q: ' 面試 ' })).mode, 'search');
  assert.ok(parseChatHistoryParams(params({ beforeId: 'abc' })).error);
  assert.equal(escapeLike('50%_\\'), '50\\%\\_\\\\');
});

test('訊息合併：輪詢不洗掉已翻出的歷史、去重排序', () => {
  const merged = mergeChatMessages([{ id: 1 }, { id: 2 }], [{ id: 2, body: 'new' }, { id: 3 }]);
  assert.deepEqual(merged.map(m => m.id), [1, 2, 3]);
  assert.equal(merged[1].body, 'new');
});

// ---- 附件加密 ----
test('附件驗證與加密：magic bytes、AES-GCM 往返、檔名清洗', () => {
  assert.equal(detectContentType(Buffer.from('%PDF-1.7')), 'application/pdf');
  assert.equal(detectContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(detectContentType(Buffer.from('MZ executable')), null);
  const key = documentKey({ HR_DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') });
  assert.equal(key.length, 32);
  assert.equal(documentKey({}), null);
  const plain = Buffer.from('%PDF-hello');
  const sealed = encryptFile(plain, key);
  assert.notDeepEqual(sealed.encrypted, plain);
  assert.deepEqual(decryptFile({ iv: sealed.iv, authTag: sealed.authTag, encrypted: sealed.encrypted }, key), plain);
  assert.equal(cleanFilename('../etc/passwd.pdf'), '.._etc_passwd.pdf');
});

// ---- 未接來電 ----
test('未接來電系統訊息：寫入房間＋推播被叫者（不含撥打者），三語可翻', async () => {
  const calls = [];
  const pushed = [];
  const id = await recordMissedCall(
    { roomId: 9, from: '王小明', startedBy: 'member:3', video: true, reason: 'no-answer', keys: ['member:3', 'member:4'], title: '案件房' },
    { run: async (sql, params) => { calls.push(params); return [{ id: 77 }]; },
      notify: async message => { pushed.push(message); } });
  assert.equal(id, 77);
  assert.equal(calls[0][0], 9);
  assert.equal(calls[0][1], 3);
  assert.match(calls[0][4], /未接來電：王小明 撥打了視訊通話，無人接聽/);
  assert.deepEqual(pushed[0].keys, ['member:4']);
  assert.match(translateChatSystemMessage(calls[0][4], 'en'), /Missed call: 王小明 started a video call; no one answered/);
  assert.match(missedCallBody({ from: 'A', reason: 'declined' }), /對方已拒接/);
});

test('CallHub：響鈴逾時沒人接觸發未接；接通過就不算未接', () => {
  const secret = 'test-secret';
  const missed = [];
  const timers = [];
  const hub = new CallHub({ secret, ringMs: 1000, nudgeMs: 0, dropGraceMs: 0,
    onMissed: call => missed.push(call),
    setTimer: (fn) => { timers.push(fn); return { unref() {} }; }, clearTimer: () => {} });
  const conn = (key, name) => ({ id: key, key, name, roomId: null, sent: [], send(m) { this.sent.push(m); } });
  const caller = conn('member:1', '撥打者');
  hub.addConnection(caller);
  hub.handle(caller, { t: 'start', video: false, ticket: signTicket({ k: 'member:1', r: 5, invitees: ['member:2'], ct: '案件房' }, secret, 60) });
  timers[0](); // ring timeout
  assert.equal(missed.length, 1);
  assert.equal(missed[0].roomId, 5);
  assert.deepEqual(missed[0].keys, ['member:2']);

  // 接通後掛斷：不寫未接
  const caller2 = conn('member:1', '撥打者');
  const peer = conn('member:2', '接聽者');
  hub.addConnection(caller2); hub.addConnection(peer);
  hub.handle(caller2, { t: 'start', video: false, ticket: signTicket({ k: 'member:1', r: 6, invitees: ['member:2'], ct: '案件房' }, secret, 60) });
  hub.handle(peer, { t: 'join', ticket: signTicket({ k: 'member:2', r: 6, invitees: ['member:1'], ct: '案件房' }, secret, 60) });
  hub.handle(caller2, { t: 'leave' });
  hub.handle(peer, { t: 'leave' });
  assert.equal(missed.length, 1);
});

// ---- 入口面盤點（原始碼斷言）：單一 HrChat 共用、附件權限同房間、通話選對象交集 ----
test('聊天入口面：管理／成員／訓練中心共用同一 HrChat，附件與通話權限不放寬', async () => {
  const [management, portal, chatRoute, attachmentRoute, callRoute] = await Promise.all([
    readFile(new URL('../src/components/HrManagement.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HrMemberPortal.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/app/api/hr/chat/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/app/api/hr/chat/attachment/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/app/api/hr/call/route.js', import.meta.url), 'utf8'),
  ]);
  assert.match(management, /<HrChat\/>/);
  assert.match(portal, /<HrChat \/>/);
  // 附件上傳與下載都先過 accessibleRoom
  assert.equal((attachmentRoute.match(/accessibleRoom\(query/g) || []).length, 2);
  assert.match(attachmentRoute, /MAX_UPLOAD_SIZE/);
  assert.match(attachmentRoute, /detectContentType/);
  // 搜尋與分頁都在 accessibleRoom 之後（同一 handler 內順序）
  assert.ok(chatRoute.indexOf('accessibleRoom(query, Number(roomId)') < chatRoute.indexOf('parseChatHistoryParams(searchParams)'));
  // 通話選對象與房間成員交集
  assert.match(callRoute, /targetMemberIds/);
  assert.match(callRoute, /allInvitees\.filter/);
});

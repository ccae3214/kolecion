// 第四輪第 14 項：全量 payload 拆分。
// 純函式行為 + 原始碼斷言（比照既有測試慣例）：
// submissions 不再全域靜默截斷 200、per-view 分頁、ETag/304、
// 輪詢合併（HrReminders 吃 data prop）、依角色 code splitting、影片長快取。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseHrView, pageMeta, mergeSubmissions, mergeActivity,
  hasOlderSubmissions, olderSubmissionsUrl, activityPageUrl, etagMatches,
  SUBMISSIONS_PER_REQUIREMENT,
} from '../src/lib/hr-payload-split.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('parseHrView：core 預設、activity/submissions 分頁參數、未知 view 相容退回 core', () => {
  assert.deepEqual(parseHrView(new URLSearchParams('')), { view: 'core' });
  assert.deepEqual(parseHrView(new URLSearchParams('view=core')), { view: 'core' });
  assert.deepEqual(parseHrView(new URLSearchParams('view=unknown')), { view: 'core' });
  assert.deepEqual(parseHrView(new URLSearchParams('view=activity&before=99&limit=10')),
    { view: 'activity', before: 99, caseId: null, limit: 10 });
  assert.deepEqual(parseHrView(new URLSearchParams('view=activity&caseId=7')),
    { view: 'activity', before: null, caseId: 7, limit: 50 });
  assert.deepEqual(parseHrView(new URLSearchParams('view=submissions&requirementId=5&before=12')),
    { view: 'submissions', requirementId: 5, before: 12, limit: 20 });
  // 不合法編號不進 SQL：before/requirementId 變 null，limit 夾在上限內。
  assert.equal(parseHrView(new URLSearchParams('view=activity&before=1;DROP')).before, null);
  assert.equal(parseHrView(new URLSearchParams('view=activity&limit=9999')).limit, 100);
  assert.equal(parseHrView(new URLSearchParams('view=submissions&requirementId=-3')).requirementId, null);
});

test('pageMeta：滿頁才 hasMore，nextBefore 是本頁最小 id', () => {
  assert.deepEqual(pageMeta([{ id: 9 }, { id: 7 }], 2), { returned: 2, hasMore: true, nextBefore: 7 });
  assert.deepEqual(pageMeta([{ id: 9 }], 2), { returned: 1, hasMore: false, nextBefore: 9 });
  assert.deepEqual(pageMeta([], 50), { returned: 0, hasMore: false, nextBefore: null });
});

test('mergeSubmissions：去重且最新版在前（history[0] 不變）', () => {
  const merged = mergeSubmissions(
    [{ id: 3, version_number: 3 }, { id: 2, version_number: 2 }],
    [{ id: 2, version_number: 2 }, { id: 1, version_number: 1 }],
  );
  assert.deepEqual(merged.map(row => row.id), [3, 2, 1]);
  assert.deepEqual(mergeActivity([{ id: 5 }], [{ id: 9 }, { id: 5 }]).map(row => row.id), [9, 5]);
});

test('hasOlderSubmissions：以 submission_count 總數為準，舊 payload 不誤報', () => {
  assert.equal(hasOlderSubmissions({ submission_count: 7 }, SUBMISSIONS_PER_REQUIREMENT), true);
  assert.equal(hasOlderSubmissions({ submission_count: 3 }, 3), false);
  assert.equal(hasOlderSubmissions({}, 3), false);
  assert.equal(hasOlderSubmissions(null, 0), false);
  assert.equal(olderSubmissionsUrl(5, 12), '/api/hr?view=submissions&requirementId=5&before=12');
  assert.equal(activityPageUrl(null, 7), '/api/hr?view=activity&caseId=7');
});

test('etagMatches：單值、清單、弱驗證與 *', () => {
  assert.equal(etagMatches('"abc"', '"abc"'), true);
  assert.equal(etagMatches('W/"abc"', '"abc"'), true);
  assert.equal(etagMatches('"x", "abc"', '"abc"'), true);
  assert.equal(etagMatches('*', '"abc"'), true);
  assert.equal(etagMatches('"xyz"', '"abc"'), false);
  assert.equal(etagMatches('', '"abc"'), false);
  assert.equal(etagMatches(null, '"abc"'), false);
});

test('route GET：submissions 分組取窗取代全域 LIMIT 200，計數口徑一致', () => {
  const route = read('src/app/api/hr/route.js');
  assert.ok(!/ORDER BY s\.created_at DESC, s\.id DESC LIMIT 200/.test(route), '全域靜默截斷 200 應移除');
  assert.ok(route.includes('ROW_NUMBER() OVER (PARTITION BY s.requirement_id'));
  assert.ok(route.includes('version_rank <= ${SUBMISSIONS_PER_REQUIREMENT}'));
  assert.ok(route.includes('AS submission_count'));
  assert.ok(route.includes('AS latest_approved_at'));
  // 欄位白名單：submissions 不再 s.*，不下 submitted_by。
  assert.ok(!route.includes('SELECT s.*'));
  assert.ok(route.includes('SUBMISSION_COLUMNS'));
});

test('route GET：per-view 只跑一條查詢且沿用 read-scope 權限範圍', () => {
  const route = read('src/app/api/hr/route.js');
  assert.ok(route.includes("hrView.view === 'activity'"));
  assert.ok(route.includes("hrView.view === 'submissions'"));
  assert.ok(route.includes('${scope.where.activity}'));
  assert.ok(route.includes('${scope.where.submissions}'));
  // activity 非管理員不下主 payload（只有管理員畫面消費）。
  assert.ok(route.includes("principal.role === 'admin'"));
  assert.ok(route.includes('ACTIVITY_CORE_LIMIT'));
  // 已完成待辦歷史窗，未完成全帶。
  assert.ok(route.includes('DONE_TASKS_PER_CASE'));
  assert.ok(route.includes("status <> 'done' OR done_rank <="));
});

test('route GET：ETag/304 與 private,no-cache', () => {
  const route = read('src/app/api/hr/route.js');
  assert.ok(route.includes('jsonWithEtag'));
  assert.ok(route.includes("status: 304"));
  assert.ok(route.includes("'Cache-Control': 'private, no-cache'"));
  assert.ok(route.includes('etagMatches'));
  const fetchLib = read('src/lib/hr-fetch.js');
  assert.ok(fetchLib.includes("'If-None-Match'"));
  assert.ok(fetchLib.includes('response.status === 304'));
});

test('欄位白名單不回退：挑選清單與工人端白名單仍在', () => {
  const route = read('src/app/api/hr/route.js');
  assert.ok(route.includes('picklistWorker'));
  assert.ok(route.includes('workerViewEmployer'));
  assert.ok(route.includes('workerViewCase'));
});

test('輪詢合併：HrReminders 吃父層 data，不再自己重抓全量', () => {
  const reminders = read('src/components/HrReminders.jsx');
  assert.ok(reminders.includes('data: hrData'));
  assert.ok(read('src/components/HrManagement.jsx').includes('<HrReminders data={data}'));
  assert.ok(read('src/components/HrMemberPortal.jsx').includes('<HrReminders data={data}'));
  // 聊天輪詢背景暫停。
  const chat = read('src/components/HrChat.jsx');
  assert.ok(chat.includes("document.visibilityState!=='visible'"));
});

test('依角色 code splitting：重元件 dynamic import，PortalStyles 抽出', () => {
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("dynamic(() => import('@/components/HrTrainingCenterWorkspace')"));
  assert.ok(!portal.includes("import HrTrainingCenterWorkspace from"));
  const management = read('src/components/HrManagement.jsx');
  assert.ok(management.includes("dynamic(() => import('@/components/HrTrainingCenterWorkspace')"));
  assert.ok(management.includes("dynamic(() => import('@/components/HrAdminAgencyWorkspace')"));
  assert.ok(management.includes("from '@/components/HrPortalStyles'"));
  assert.ok(!management.includes("from '@/components/HrMemberPortal'"));
  const styles = read('src/components/HrPortalStyles.jsx');
  assert.ok(styles.includes('export function PortalStyles()'));
  // 舊引用相容：HrMemberPortal 仍 re-export PortalStyles。
  assert.ok(portal.includes('export { PortalStyles };'));
});

test('影片長快取標頭，語音維持 immutable', () => {
  const config = read('next.config.js');
  assert.ok(config.includes('"/videos/:path*"'));
  assert.ok(config.includes('public, max-age=604800, stale-while-revalidate=86400'));
  const tts = read('src/app/tts-audio/[hash]/route.js');
  assert.ok(tts.includes('immutable'));
});

test('三處文件清單都有載入更舊版本入口', () => {
  for (const file of ['src/components/HrManagement.jsx', 'src/components/HrMemberPortal.jsx', 'src/components/HrAgencyWorkspaceTabs.jsx']) {
    const source = read(file);
    assert.ok(source.includes('useOlderSubmissions'), file);
    assert.ok(source.includes('載入更舊版本'), file);
  }
});

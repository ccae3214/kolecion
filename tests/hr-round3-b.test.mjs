import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sortChatRooms, shouldSendChatOnEnter, readChatDrafts, writeChatDrafts, CHAT_DRAFTS_KEY } from '../src/lib/hr-chat-ui.js';
import { readListMemory, writeListMemory } from '../src/lib/hr-list-memory.js';
import { agencyTodayList } from '../src/lib/hr-agency-today.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const fakeStorage = () => {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    map,
  };
};

// ---- 第 4 項：聊天 ----

test('第三輪4：聊天房間未讀優先，其次依最後訊息時間', () => {
  const rooms = [
    { id: 1, unreadCount: 0, lastMessageAt: '2026-12-21T10:00:00Z' },
    { id: 2, unreadCount: 3, lastMessageAt: '2026-12-20T10:00:00Z' },
    { id: 3, unreadCount: 1, lastMessageAt: '2026-12-21T12:00:00Z' },
    { id: 4, unreadCount: 0, lastMessageAt: null },
    { id: 5, unreadCount: 3, lastMessageAt: '2026-12-21T09:00:00Z' },
  ];
  assert.deepEqual(sortChatRooms(rooms).map(room => room.id), [5, 2, 3, 1, 4]);
  assert.deepEqual(rooms.map(room => room.id), [1, 2, 3, 4, 5], '不改動輸入順序');
  const chat = read('src/components/HrChat.jsx');
  assert.match(chat, /sortChatRooms\(keyword\?rooms\.filter/, '清單與搜尋結果都未讀優先');
});

test('第三輪4：主聊天 Enter 送出，Shift+Enter／組字／手機虛擬鍵盤不誤送', () => {
  assert.equal(shouldSendChatOnEnter({ key: 'Enter' }), true);
  assert.equal(shouldSendChatOnEnter({ key: 'Enter', shiftKey: true }), false);
  assert.equal(shouldSendChatOnEnter({ key: 'Enter', nativeEvent: { isComposing: true } }), false);
  assert.equal(shouldSendChatOnEnter({ key: 'Enter', keyCode: 229 }), false);
  assert.equal(shouldSendChatOnEnter({ key: 'Enter' }, { coarsePointer: true }), false, '手機 Enter 只換行');
  assert.equal(shouldSendChatOnEnter({ key: 'a' }), false);
  const chat = read('src/components/HrChat.jsx');
  assert.match(chat, /shouldSendChatOnEnter\(event,\{coarsePointer:isCoarsePointer\(\)\}\)/, '主聊天輸入框接 Enter 送出');
});

test('第三輪4：分房草稿各自保留、空草稿清除、壞資料退回空', () => {
  const storage = fakeStorage();
  writeChatDrafts({ 7: '給七號房', 9: '給九號房', 11: '' }, storage);
  assert.deepEqual(readChatDrafts(storage), { 7: '給七號房', 9: '給九號房' });
  writeChatDrafts({}, storage);
  assert.equal(storage.getItem(CHAT_DRAFTS_KEY), null, '全空時移除 key');
  storage.setItem(CHAT_DRAFTS_KEY, '{壞掉的 json');
  assert.deepEqual(readChatDrafts(storage), {});
  const chat = read('src/components/HrChat.jsx');
  assert.match(chat, /drafts\[selectedRoomId\]/, '草稿依房間分開');
  assert.match(chat, /writeChatDrafts\(next\)/, '草稿寫回 sessionStorage');
});

test('第三輪4：仲介今天要推加聊天未讀列，點了開該房；管理員代入版不列', () => {
  const data = {
    role: 'agency', agencyType: 'taiwan', agencyId: 1,
    cases: [], jobOrders: [], orderAgencies: [], orderRoutes: [], orderCandidates: [],
    workers: [], requirements: [], tasks: [], expiryReminders: [], agencyProfileGaps: [],
  };
  const rooms = [
    { id: 3, title: 'C-3 · Ana／李家', unreadCount: 2, lastMessage: '你好', lastMessageAt: '2026-12-21T09:00:00Z' },
    { id: 4, title: '機構群組', unreadCount: 0, lastMessage: '', lastMessageAt: null },
    { id: 5, title: '私訊', unreadCount: 5, lastMessage: '在嗎', lastMessageAt: '2026-12-21T08:00:00Z' },
  ];
  const { items } = agencyTodayList(data, rooms);
  const chat = items.filter(item => item.kind === 'chat');
  assert.deepEqual(chat.map(item => item.roomId), [5, 3], '只列未讀、未讀多者先');
  assert.deepEqual(chat[0].target, { roomId: 5 });
  assert.equal(chat[0].tab, 'chat');
  assert.equal(agencyTodayList(data).items.filter(item => item.kind === 'chat').length, 0, '不傳房間就不列（管理員代入版）');
  const today = read('src/components/HrAgencyToday.jsx');
  assert.match(today, /chatUnread/, '成員端才抓聊天未讀');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /<HrAgencyToday data=\{data\} onNavigate=\{navigateWithTarget\} chatUnread \/>/, '只有成員端啟用');
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /tab === 'chat' && target\?\.roomId != null/, '點列切聊天並開該房');
});

// ---- 第 5 項：儲存後直達下一步 ----

test('第三輪5：會員審核留在佇列、雇主建單直達挑選區、台仲建單定位選工區、錄用跳程序頁', () => {
  const management = read('src/components/HrManagement.jsx');
  assert.doesNotMatch(management, /setActive\('members'\)/, '審核不再跳未篩選名冊');
  assert.match(management, /審核留在佇列/, 'modal 開在佇列上，儲存後審下一位');
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.match(portal, /\/hr\/matching\/pick\/\$\{Number\(result\.id\)\}/, '雇主建單成功直達挑選區');
  assert.match(portal, /hr:focus-matching-order/, '台仲代雇主建單定位選工區');
  assert.match(portal, /setActiveWorkspaceTab\('process'\)/, '雇主錄用後跳來台程序');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /hr:focus-matching-order/, '共用分頁接收建單定位');
  assert.match(tabs, /matching-order-\$\{focus\.orderId\}/, '捲到該需求單');
  assert.match(tabs, /onHired=\{body => navigateWithTarget\('process'/, '代雇主錄用後跳來台程序');
  const assist = read('src/components/HrOrderAssist.jsx');
  assert.match(assist, /if \(status === 'passed'\) onHired\?\.\(body\)/, '錄用成功才回呼');
  const adminAgency = read('src/components/HrAdminAgencyWorkspace.jsx');
  assert.match(adminAgency, /hr:focus-matching-order/, '管理員代建單也定位選工區');
});

// ---- 第 12 項：搜尋／篩選記憶＋統一搜尋欄 ----

test('第三輪12：清單記憶存 sessionStorage、型別不符退回預設、清單互不干擾', () => {
  const storage = fakeStorage();
  writeListMemory('member-agency-employers', '李家', storage);
  writeListMemory('member-agency-workers', 'Ana', storage);
  assert.equal(readListMemory('member-agency-employers', '', storage), '李家');
  assert.equal(readListMemory('member-agency-workers', '', storage), 'Ana', '雇主／工作者各自獨立');
  assert.equal(readListMemory('沒存過的', 'all', storage), 'all');
  writeListMemory('admin-search', { 'roster-employers': '李' }, storage);
  assert.deepEqual(readListMemory('admin-search', {}, storage), { 'roster-employers': '李' });
  storage.setItem('hr-list-memory:壞掉的', '{json');
  assert.equal(readListMemory('壞掉的', '', storage), '');
  storage.setItem('hr-list-memory:型別不符', JSON.stringify(123));
  assert.equal(readListMemory('型別不符', '', storage), '');
});

test('第三輪12：共用 SearchBar 有清除 X、主要清單接記憶、搜尋欄不依筆數消失', () => {
  const bar = read('src/components/HrSearchBar.jsx');
  assert.match(bar, /清除搜尋/, '清除 X 有三語標籤');
  assert.match(bar, /onChange\(''\)/, '點 X 清除');
  const records = read('src/components/HrMemberAgencyRecords.jsx');
  assert.match(records, /useListMemoryState\('member-agency-employers'/, '雇主清單搜尋記憶');
  assert.match(records, /useListMemoryState\('member-agency-workers'/, '工作者清單搜尋記憶');
  const tabs = read('src/components/HrAgencyWorkspaceTabs.jsx');
  assert.doesNotMatch(tabs, /length > 3 && <label className="process-case-search"/, '來台程序搜尋欄不依筆數消失');
  assert.match(tabs, /useListMemoryState\(`matching-\$\{mode\}-\$\{agencyType\}`/, '媒合清單搜尋記憶（成員端也有搜尋欄）');
  const portal = read('src/components/HrMemberPortal.jsx');
  assert.doesNotMatch(portal, /workerCases\.length>3&&<label className="process-case-search"/, '雇主／工作者程序搜尋欄不依筆數消失');
  assert.match(portal, /useListMemoryState\('member-employer-orders-search'/, '雇主需求單搜尋記憶');
  // 篩選記憶 key 換版且預設「進行中」，已取消／已錄用額滿預設不列入需求與配對
  assert.match(portal, /useListMemoryState\('member-employer-orders-progress-v2','active'\)/, '雇主需求單篩選記憶');
  const management = read('src/components/HrManagement.jsx');
  assert.match(management, /useListMemoryState\('admin-search', \{\}\)/, '管理端每清單一份搜尋記憶');
  assert.match(management, /roster-\$\{rosterView\}/, '名冊子分頁各自獨立');
  assert.doesNotMatch(management, /switchRosterView\(view\) \{ setRosterView\(view\); setQuickFilter\(''\); setSearch\(''\)/, '切子分頁不再清搜尋');
});

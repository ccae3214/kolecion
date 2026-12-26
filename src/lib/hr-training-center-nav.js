// 訓練中心導航（第一性原則第二輪第 13 項）：成員端原本 9 項平鋪
// （今天／訓練安排／老師與證照／課程／開班與日期／證照批次／學員報名／聊天室／操作紀錄），
// 手機底部列前 5 項是低頻的老師／課程，高頻的學員報名／聊天被擠進「更多」。
// 重排成 6 組＋更多，順序按使用頻率（今天、學習與成績、學員、聊天在前，手機底部列就是這個順序）：
//   今天／學習與成績／學員（學員報名＋訓練安排）／聊天／班別（開班與日期＋證照批次＋課程）／老師／操作紀錄
// 「學習與成績」原本埋在「今天」下半部，管理員代入時找不到，改為獨立分頁（id 沿用舊 progress）。
// 內容分頁的 id 全部保留舊值當次層 id，渲染分支、權限與功能不動；
// 舊跳轉（提醒事件、書籤式 tab 值）經 resolveTcTab 對應到新分組的次層。
// 管理員代入訓練中心工作區共用同一元件：沒有訓練安排／聊天（extraTabs 未傳），
// 導航自動少聊天組、學員組只剩學員報名，其餘分組與成員端一致。

// 分組定義：subs[0] 是點分組時的預設次層（學員預設高頻的學員報名、班別預設開班與日期）。
// requiresExtra：該次層／分組只有外層有傳 extraTabs 對應 id 時才存在（訓練安排、聊天）。
export const TC_NAV_GROUPS = Object.freeze([
  { id: 'today', label: '今天', labelEn: 'Today', labelTl: 'Ngayon', subs: [{ id: 'today', label: '今天' }] },
  { id: 'progress', label: '學習與成績', labelEn: 'Learning & Scores', labelTl: 'Pag-aaral at Marka', subs: [{ id: 'progress', label: '學習與成績' }] },
  { id: 'learners', label: '學員', labelEn: 'Students', labelTl: 'Mga estudyante', subs: [{ id: 'students', label: '學員報名' }, { id: 'arrangement', label: '訓練安排', requiresExtra: 'arrangement' }] },
  { id: 'chat', label: '聊天', labelEn: 'Chat', labelTl: 'Chat', requiresExtra: 'chat', subs: [{ id: 'chat', label: '聊天' }] },
  { id: 'classGroups', label: '班別', labelEn: 'Classes', labelTl: 'Mga klase', subs: [{ id: 'classes', label: '開班與日期' }, { id: 'batches', label: '證照批次' }, { id: 'courses', label: '課程' }] },
  { id: 'teachers', label: '老師', labelEn: 'Teachers', labelTl: 'Mga guro', subs: [{ id: 'teachers', label: '老師' }] },
  { id: 'audit', label: '操作紀錄', labelEn: 'Activity log', labelTl: 'Log ng aktibidad', subs: [{ id: 'audit', label: '操作紀錄' }] },
]);

// 舊分頁值 → 現在承載該內容的次層 id：
//   overview（舊總覽）→ 今天；progress 現在是「學習與成績」獨立分頁的次層 id，原值直達
//   其餘舊 id（teachers／courses／classes／batches／students／arrangement／chat／audit）
//   本身就是次層 id，原值直達，落點不變。
const LEGACY_TAB_ALIASES = Object.freeze({ overview: 'today', more: 'audit' });

// 依外層實際提供的 extraTabs id 過濾出這個人看得到的導航分組與次層。
export function tcNavGroups(extraTabIds = []) {
  const extra = new Set(extraTabIds);
  return TC_NAV_GROUPS
    .filter(group => !group.requiresExtra || extra.has(group.requiresExtra))
    .map(group => ({ ...group, subs: group.subs.filter(sub => !sub.requiresExtra || extra.has(sub.requiresExtra)) }))
    .filter(group => group.subs.length > 0);
}

// 內容分頁 id 屬於哪個導航分組；認不得回傳 null。
export function tcGroupForTab(tab, extraTabIds = []) {
  const id = LEGACY_TAB_ALIASES[tab] || tab;
  return tcNavGroups(extraTabIds).find(group => group.subs.some(sub => sub.id === id))?.id || null;
}

// 任意傳入的 tab 值（舊分頁 id、新分組 id、舊總覽／學習與成績）→ 實際要顯示的內容分頁 id：
//   舊次層 id 直達該次層；分組 id 落到該組預設次層（舊「更多」直達操作紀錄）；
//   看不到的分組／次層（例如管理員代入時傳入 chat／arrangement）與認不得的值回傳 null，呼叫端維持現況。
export function resolveTcTab(tab, extraTabIds = []) {
  const id = LEGACY_TAB_ALIASES[tab] || tab;
  const groups = tcNavGroups(extraTabIds);
  if (groups.some(group => group.subs.some(sub => sub.id === id))) return id;
  const group = groups.find(item => item.id === id);
  return group ? group.subs[0].id : null;
}

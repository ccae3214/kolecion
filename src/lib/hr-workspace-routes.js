// 會員工作區每個分頁的網址。重新整理、分享連結、瀏覽器上一頁／下一頁都停在同一個分頁。
// 切換分頁只更換網址列（history.pushState），不重新載入頁面；伺服器端由 /hr/[tab] 與 /hr/matching 顯示同一個會員頁。
//
// UI 改版第 10 項：主導航按角色重排成 4–5 項（workspaceTabsFor），其餘既有分頁收進「更多」
// （workspaceMoreTabsFor）。內容分頁的 id 與網址全部不變，舊網址、推播深連結、書籤照樣落在
// 對應內容；只有被併進其他頁的分頁（工作者的文件／程序／紀錄、雇主的工作起點）用
// resolveWorkspaceTab 映射到併入的那一頁。

export const WORKSPACE_TAB_PATHS = Object.freeze({
  start: '/hr',
  matching: '/hr/matching',
  agencyEmployer: '/hr/records',
  documents: '/hr/documents',
  process: '/hr/process',
  training: '/hr/training',
  chat: '/hr/chat',
  auditLog: '/hr/audit-log',
  activityLog: '/hr/activity',
  basic: '/hr/profile',
  more: '/hr/more',
});

// /hr/[tab] 動態路由接受的網址片段（/hr/matching 有自己的頁面，不在這裡）。
export const WORKSPACE_TAB_SLUGS = Object.freeze(
  Object.fromEntries(Object.entries(WORKSPACE_TAB_PATHS)
    .filter(([tab]) => tab !== 'start' && tab !== 'matching')
    .map(([tab, path]) => [path.slice('/hr/'.length), tab])),
);

export function workspacePathForTab(tab) {
  return WORKSPACE_TAB_PATHS[tab] || WORKSPACE_TAB_PATHS.start;
}

// 網址 → 分頁。首頁（/、/hr）是工作起點；雇主的新增需求單、挑選區子頁面屬於「需求與配對」。認不得的網址回傳 null。
export function workspaceTabFromPath(pathname) {
  const path = String(pathname || '').replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/hr') return 'start';
  if (path === '/hr/matching' || path === '/hr/matching/new' || /^\/hr\/matching\/pick\/\d+$/.test(path)) return 'matching';
  const slug = /^\/hr\/([a-z-]+)$/.exec(path)?.[1];
  return slug && Object.hasOwn(WORKSPACE_TAB_SLUGS, slug) ? WORKSPACE_TAB_SLUGS[slug] : null;
}

// 主導航（手機底部列就是這 4–5 項，「更多」在最後）：
//   菲律賓仲介：今天要推／工作者／需求與配對／聊天／更多
//   台灣仲介：  今天要推／需求與配對／雇主／聊天／更多
//   雇主：      我的需求／文件／聊天／更多
//   工作者：    下一步／訓練課程／聊天／我的資料
// 待審核會員、訓練中心沒有這份分頁，回傳空陣列。
export function workspaceTabsFor({ role, agencyType } = {}) {
  if (role === 'worker') return ['start', 'training', 'chat', 'basic'];
  if (role === 'employer') return ['matching', 'documents', 'chat', 'more'];
  if (role === 'agency') {
    return agencyType === 'philippines'
      ? ['start', 'agencyEmployer', 'matching', 'chat', 'more']
      : ['start', 'matching', 'agencyEmployer', 'chat', 'more'];
  }
  return [];
}

// 「更多」收納的既有分頁（內容元件全部保留，只是入口移到更多頁）：
//   仲介：文件、來台程序、操作紀錄（機構管理者）、機構資料
//   雇主：來台程序、仲介／雇主資料、操作紀錄、基本資料
//   工作者沒有更多：文件與程序併入「下一步」，仲介／雇主資料與操作紀錄併入「我的資料」。
export function workspaceMoreTabsFor({ role, isAgencyAdmin = false } = {}) {
  if (role === 'employer') return ['process', 'agencyEmployer', 'activityLog', 'basic'];
  if (role === 'agency') return ['documents', 'process', ...(isAgencyAdmin ? ['auditLog'] : []), 'basic'];
  return [];
}

// 這個會員所有到達得了的分頁（主導航＋更多收納）。看不到的分頁（例如工作者打開
// /hr/matching、非機構管理者打開 /hr/audit-log）不在這裡，畫面會改回主導航第一項。
export function workspaceContentTabsFor(options = {}) {
  return [...workspaceTabsFor(options), ...workspaceMoreTabsFor(options)];
}

// 舊分頁值（舊網址、舊書籤、其他元件傳入的 tab）映射到現在承載該內容的分頁：
//   工作者：必要文件與來台程序都在「下一步」一頁（階段卡含文件與程序位置），
//           仲介／雇主資料與操作紀錄在「我的資料」。
//   雇主：  工作起點（需求媒合進度＋下一步卡）併入「我的需求」最上方。
//   仲介：  分頁 id 全部不變，只是文件／程序／紀錄／機構資料改從「更多」進入。
export function resolveWorkspaceTab(tab, { role } = {}) {
  if (role === 'worker') {
    if (tab === 'documents' || tab === 'process') return 'start';
    if (tab === 'agencyEmployer' || tab === 'activityLog') return 'basic';
  }
  if (role === 'employer' && tab === 'start') return 'matching';
  return tab;
}

// 系統管理員代入仲介工作區（第二輪第 16 項）：主導航／「更多」直接由成員端
// workspaceTabsFor／workspaceMoreTabsFor 推導，兩邊結構不會再漂移。
// 差異只有兩處：聊天在管理頁（不分機構），主導航拿掉 chat（3 項＋更多）；
// 操作紀錄管理員恆可看（成員端只給機構管理者，所以 isAgencyAdmin 傳 true），
// 菲版「更多」多一項進度管理（管理員專屬的工作者視角總覽）。
export function adminAgencyPrimaryTabsFor(agencyType) {
  return workspaceTabsFor({ role: 'agency', agencyType }).filter(tab => tab !== 'chat');
}

export function adminAgencyMoreTabsFor(agencyType) {
  const tabs = workspaceMoreTabsFor({ role: 'agency', isAgencyAdmin: true });
  if (agencyType !== 'philippines') return tabs;
  const processIndex = tabs.indexOf('process');
  return [...tabs.slice(0, processIndex + 1), 'progressManage', ...tabs.slice(processIndex + 1)];
}

// 舊分頁記憶相容：舊版全攤的 7–8 項 id（documents／process／auditLog／basic／
// progressManage）現在收在「更多」裡，id 不變、照樣落在對應內容；
// 認不得的值（例如成員端才有的 chat）回今天要推，不讓畫面空白。
export function resolveAdminAgencyTab(saved, agencyType) {
  const known = [...adminAgencyPrimaryTabsFor(agencyType), ...adminAgencyMoreTabsFor(agencyType)];
  return known.includes(saved) ? saved : 'start';
}

// 會員工作區每個分頁的網址。重新整理、分享連結、瀏覽器上一頁／下一頁都停在同一個分頁。
// 切換分頁只更換網址列（history.pushState），不重新載入頁面；伺服器端由 /hr/[tab] 與 /hr/matching 顯示同一個會員頁。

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

// 這個會員看得到的分頁（與選單一致）。待審核會員、訓練中心沒有分頁，回傳空陣列。
export function workspaceTabsFor({ role, isAgencyAdmin = false } = {}) {
  if (!['worker', 'employer', 'agency'].includes(role)) return [];
  return [
    'start',
    ...(role === 'agency' || role === 'employer' ? ['matching'] : []),
    'agencyEmployer', 'documents', 'process',
    ...(role === 'worker' ? ['training'] : []),
    'chat',
    ...(role === 'agency' && isAgencyAdmin ? ['auditLog'] : []),
    ...(role === 'worker' || role === 'employer' ? ['activityLog'] : []),
    'basic',
  ];
}

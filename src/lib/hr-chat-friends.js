// 聊天室好友列表。
// 1) 在群組裡「單獨聊天過」（私訊聊天室裡至少有一則訊息）的人，自動成為好友。
// 2) 系統管理員彼此都找得到：管理員不屬於任何仲介／案件，不會出現在任何群組會員清單，
//    所以另外提供「系統管理員名錄」，讓管理員可以直接私訊、撥打給其他管理員。

// 與 /api/hr/chat 的 getReaderKey 相同的規則：用環境變數登記的管理員（沒有會員編號）用 admin:<email 或 LINE ID>，
// 其他人用 member:<會員編號>。這樣不論從群組清單或名錄找到同一個人，私訊與來電都會送到他實際登入時用的識別碼。
export function memberChatKey(member, adminEmails = [], adminLineIds = []) {
  const email = String(member?.email || '').trim().toLowerCase();
  const lineUserId = String(member?.line_user_id || '');
  const envAdmin = (!!email && adminEmails.includes(email)) || (!!lineUserId && adminLineIds.includes(lineUserId));
  return envAdmin ? `admin:${email || lineUserId}` : `member:${member.id}`;
}

export function isAdminFriend(row) {
  return String(row?.key || '').startsWith('admin:') || row?.admin_scope === 'system' || row?.role === 'system_admin';
}

// 環境變數管理員沒有 hr_members 資料列，登入聊天室時把名字記下來，其他管理員才找得到他。
export async function rememberAdminIdentity(run, key, name) {
  const displayName = String(name || '').trim() || '管理者';
  await run(`INSERT INTO hr_chat_directory(participant_key,display_name) VALUES($1,$2)
    ON CONFLICT(participant_key) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=NOW()
    WHERE hr_chat_directory.display_name IS DISTINCT FROM EXCLUDED.display_name`, [key, displayName]);
}

// 回傳 [{key,name,role,agencyName,memberId,roomId,chatted}]；roomId 是已存在的私訊聊天室（沒有則為 null）。
export async function listFriends(run, { principal, selfKey, adminEmails = [], adminLineIds = [] }) {
  const chatted = await run(`SELECT p.participant_key AS key,COALESCE(m.display_name,p.display_name) AS name,p.member_id,r.id AS room_id,
      m.role,m.admin_scope,a.name AS agency_name
    FROM hr_chat_participants me
    JOIN hr_chat_rooms r ON r.id=me.room_id AND r.room_type='direct'
    JOIN hr_chat_participants p ON p.room_id=r.id AND p.participant_key<>me.participant_key
    LEFT JOIN hr_members m ON m.id=p.member_id
    LEFT JOIN hr_agencies a ON a.id=m.agency_id
    WHERE me.participant_key=$1 AND (m.id IS NULL OR m.active=TRUE)
      AND EXISTS(SELECT 1 FROM hr_chat_messages x WHERE x.room_id=r.id)`, [selfKey]);
  const friends = new Map();
  for (const row of chatted) {
    friends.set(row.key, {
      key: row.key, name: row.name, role: isAdminFriend(row) ? 'admin' : (row.role || ''), agencyName: row.agency_name || '',
      memberId: row.member_id ? Number(row.member_id) : null, roomId: Number(row.room_id), chatted: true,
    });
  }
  if (principal?.role === 'admin') {
    const admins = await run(`SELECT m.id,m.email,m.line_user_id,m.display_name FROM hr_members m
      WHERE m.active=TRUE AND (m.admin_scope='system' OR m.role='system_admin')`);
    const directory = await run('SELECT participant_key,display_name FROM hr_chat_directory');
    const candidates = [
      ...admins.map(row => ({ key: memberChatKey(row, adminEmails, adminLineIds), name: row.display_name, memberId: Number(row.id) })),
      ...directory.map(row => ({ key: row.participant_key, name: row.display_name, memberId: null })),
    ];
    for (const item of candidates) {
      if (item.key === selfKey) continue;
      const existing = friends.get(item.key);
      if (existing) { existing.role = 'admin'; continue; }
      friends.set(item.key, { key: item.key, name: item.name, role: 'admin', agencyName: '', memberId: item.memberId, roomId: null, chatted: false });
    }
  }
  return [...friends.values()].filter(item => item.key !== selfKey).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// ---- 系統管理員搜尋所有會員 ----
// 好友列表只有「聊過天的人」和「其他系統管理員」，管理員找不到一般會員。
// 這裡讓管理員依關鍵字搜尋所有啟用中、已有身分的會員（待審核、已停用、已刪除的帳號進不了聊天室，所以不列出）。
// 伺服器端查詢並限制筆數，不把全部會員一次載入。
export const MEMBER_SEARCH_LIMIT = 30;
export const MEMBER_SEARCH_MAX_LENGTH = 100;

const ROLE_KEYWORDS = {
  worker: ['worker', '工作者', '工人', '移工'],
  employer: ['employer', '雇主', '客戶'],
  agency: ['agency', '仲介', 'staff'],
  training_center: ['training', 'center', '訓練', '訓練中心'],
  system_admin: ['admin', 'system', '管理'],
};

// LIKE 的萬用字元（% _ \）要當成一般文字，不然搜尋「%」會列出全部會員。
export const escapeLike = value => String(value ?? '').replace(/[\\%_]/g, char => `\\${char}`);

// 輸入「工作者」「worker」這類身分關鍵字時，也要找得到該身分的會員。
export function rolesMatchingKeyword(term) {
  const query = String(term ?? '').trim().toLowerCase();
  if (!query) return [];
  return Object.entries(ROLE_KEYWORDS).filter(([, words]) => words.some(word => word.includes(query))).map(([role]) => role);
}

export function normalizeMemberSearchTerm(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MEMBER_SEARCH_MAX_LENGTH);
}

const MEMBER_FIELDS = `m.id,m.email,m.line_user_id,m.display_name,m.role,m.admin_scope,a.name AS agency_name`;
// 所屬仲介：仲介員工看自己的仲介，工作者與雇主看其資料所屬的仲介，這樣用仲介名稱搜尋也找得到他們。
const MEMBER_FROM = `FROM hr_members m LEFT JOIN hr_workers w ON w.id=m.worker_id LEFT JOIN hr_employers e ON e.id=m.employer_id
    LEFT JOIN hr_agencies a ON a.id=COALESCE(m.agency_id,e.agency_id,w.agency_id)`;
const CHATTABLE = `m.active=TRUE AND m.role IS NOT NULL AND m.deleted_at IS NULL`;

function memberToFriend(row, adminEmails, adminLineIds) {
  return {
    key: memberChatKey(row, adminEmails, adminLineIds), name: row.display_name,
    role: isAdminFriend(row) ? 'admin' : (row.role || ''), agencyName: row.agency_name || '',
    memberId: Number(row.id), roomId: null, chatted: false, detail: row.email || '',
  };
}

export async function searchMembers(run, { term, selfKey, adminEmails = [], adminLineIds = [] }) {
  const clean = normalizeMemberSearchTerm(term);
  if (!clean) return [];
  const rows = await run(`SELECT ${MEMBER_FIELDS} ${MEMBER_FROM}
    WHERE ${CHATTABLE}
      AND (m.display_name ILIKE $1 ESCAPE '\\' OR m.email ILIKE $1 ESCAPE '\\' OR a.name ILIKE $1 ESCAPE '\\'
        OR w.name ILIKE $1 ESCAPE '\\' OR e.name ILIKE $1 ESCAPE '\\' OR m.role = ANY($2::text[]))
    ORDER BY m.display_name, m.id LIMIT ${MEMBER_SEARCH_LIMIT + 1}`, [`%${escapeLike(clean)}%`, rolesMatchingKeyword(clean)]);
  return rows.map(row => memberToFriend(row, adminEmails, adminLineIds)).filter(item => item.key !== selfKey).slice(0, MEMBER_SEARCH_LIMIT);
}

// 管理員從搜尋結果開私訊：以會員編號找到啟用中的會員（不是自己）。
export async function findChattableMember(run, { memberId, selfKey, adminEmails = [], adminLineIds = [] }) {
  const id = Number(memberId);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const row = (await run(`SELECT ${MEMBER_FIELDS} ${MEMBER_FROM} WHERE m.id=$1 AND ${CHATTABLE}`, [id]))[0];
  if (!row) return null;
  const friend = memberToFriend(row, adminEmails, adminLineIds);
  return friend.key === selfKey ? null : friend;
}


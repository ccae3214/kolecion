import { migrateOnce } from './migrate-once.js';
// 仲介機構自己的「基本資料」與「仲介證書」。
// 不 import '@/…'，所以 node:test 可以直接測試；db 只需要有 query(sql, params)，寫入用的 pool 需要 connect()。
// 為什麼放在獨立資料表：hr_agencies 會回傳給工作者、雇主與其他仲介（只有名稱與國家），電話、Email、地址、許可字號不應該跟著公開。
// 誰可以看：系統管理者、該仲介機構的所有成員。誰可以改：系統管理者、該機構的「仲介管理者」（與相互認證相同的規則）。

export const AGENCY_CERTIFICATE_TYPES = {
  license: { zh: '仲介許可證', en: 'Agency license' },
  registration: { zh: '公司／營業登記證', en: 'Business registration certificate' },
  guarantee: { zh: '銀行保證金保證書', en: 'Bank guarantee certificate' },
  professional: { zh: '就業服務專業人員證書', en: 'Employment service professional certificate' },
  recognition: { zh: '外國人力仲介公司認可證明', en: 'Foreign agency recognition certificate' },
  clearance: { zh: '無違反當地勞工法令證明（含中譯本）', en: 'Local labor-law compliance certificate (with translation)' },
  other: { zh: '其他證書', en: 'Other certificate' },
};
// 各類型機構可選的證書類型（上傳選單用；伺服器端接受 AGENCY_CERTIFICATE_TYPES 全部代碼）。
export const AGENCY_CERTIFICATE_TYPES_BY_AGENCY = {
  taiwan: ['license', 'registration', 'guarantee', 'professional', 'other'],
  philippines: ['license', 'registration', 'recognition', 'clearance', 'other'],
};
export const AGENCY_EVALUATION_GRADES = ['A', 'B', 'C'];
export const AGENCY_PROFESSIONAL_LIMIT = 30;
export const AGENCY_CERTIFICATE_MAX_SIZE = 10 * 1024 * 1024;
export const AGENCY_CERTIFICATE_LIMIT = 30;

export const AGENCY_PROFILE_LIMITS = { name: 160, country: 80, contactPerson: 80, phone: 40, email: 254, address: 300, licenseNumber: 80, businessId: 40, person: 80, branches: 1000, recognitionNumber: 80, professionalName: 80, professionalCertNo: 80 };

// 錯誤用代碼回傳，畫面依目前語言顯示中文或英文；error 欄位是中文備用說明。
export const AGENCY_PROFILE_ERRORS = {
  name_required: '請填寫仲介機構名稱。',
  phone_invalid: '電話只能包含數字、空格與 + - ( ) # . 符號。',
  business_id_invalid: '統一編號格式不正確（台灣仲介為 8 位數字）。',
  email_invalid: 'Email 格式不正確。',
  name_taken: '已經有同類型、同名稱的仲介機構，請換一個名稱。',
  forbidden: '只有仲介管理者可以編輯機構資料與證書。',
  not_found: '找不到仲介機構。',
  agency_required: '請指定仲介機構。',
  bad_date: '日期格式不正確。',
  amount_invalid: '金額與人數必須是 0 以上的整數。',
  grade_invalid: '評鑑等級只能是 A、B 或 C。',
  professionals_invalid: '就業服務專業人員資料格式不正確（最多 30 人，每人都要填姓名）。',
};

const text = (value, max) => (typeof value === 'string' ? value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;
export const isValidAgencyId = validId;

// 回傳 { error: code } 或 { value }。agencyType 用來決定「國家／地區」留白時的預設值。
export function normalizeAgencyProfileInput(input = {}, agencyType = 'taiwan') {
  const L = AGENCY_PROFILE_LIMITS;
  const name = text(input.name, L.name);
  if (!name) return { error: 'name_required' };
  const phone = text(input.phone, L.phone);
  if (phone && !/^[0-9+()\-#.\s]+$/.test(phone)) return { error: 'phone_invalid' };
  // 統編可留空（既有仲介還沒補）；台灣仲介填了就必須是 8 位數字，菲律賓仲介的公司登記編號格式不同，只擋怪符號。
  const businessId = text(input.businessId, L.businessId);
  if (businessId && (agencyType === 'philippines' ? !/^[0-9A-Za-z\-\s]+$/.test(businessId) : !/^\d{8}$/.test(businessId))) return { error: 'business_id_invalid' };
  const email = text(input.email, L.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'email_invalid' };
  const extra = normalizeLegalFields(input);
  if (extra.error) return { error: extra.error };
  return {
    value: {
      ...extra.value,
      name,
      country: text(input.country, L.country) || (agencyType === 'philippines' ? '菲律賓' : '台灣'),
      contact_person: text(input.contactPerson, L.contactPerson),
      phone,
      email,
      address: text(input.address, L.address),
      license_number: text(input.licenseNumber, L.licenseNumber),
      business_id: businessId,
    },
  };
}

// 台灣／菲律賓仲介的法定資格欄位（私立就業服務機構許可及管理辦法）：全部選填，空白代表尚未填寫。
const optionalInt = value => {
  const raw = typeof value === 'number' ? String(value) : text(value, 15).replace(/,/g, '');
  if (raw === '') return null;
  return /^\d{1,12}$/.test(raw) ? Number(raw) : undefined;
};
function normalizeLegalFields(input) {
  const L = AGENCY_PROFILE_LIMITS;
  const dates = {};
  for (const [key, column] of [['licenseIssuedOn', 'license_issued_on'], ['licenseExpiresOn', 'license_expires_on'], ['recognitionExpiresOn', 'recognition_expires_on'], ['notarizedOn', 'notarized_on']]) {
    const date = normalizeExpiry(input[key]);
    if (date === undefined) return { error: 'bad_date' };
    dates[column] = date;
  }
  const numbers = {};
  for (const [key, column] of [['paidInCapital', 'paid_in_capital'], ['guaranteeAmount', 'guarantee_amount'], ['staffCount', 'staff_count']]) {
    const number = optionalInt(input[key]);
    if (number === undefined) return { error: 'amount_invalid' };
    numbers[column] = number;
  }
  const grade = text(input.evaluationGrade, 1).toUpperCase();
  if (grade && !AGENCY_EVALUATION_GRADES.includes(grade)) return { error: 'grade_invalid' };
  let professionals = [];
  if (input.professionals !== undefined && input.professionals !== null) {
    if (!Array.isArray(input.professionals) || input.professionals.length > AGENCY_PROFESSIONAL_LIMIT) return { error: 'professionals_invalid' };
    for (const row of input.professionals) {
      const name = text(row?.name, L.professionalName);
      const certificateNo = text(row?.certificateNo, L.professionalCertNo);
      if (!name && !certificateNo) continue;
      if (!name) return { error: 'professionals_invalid' };
      professionals.push({ name, certificateNo });
    }
  }
  return {
    value: {
      ...dates, ...numbers, evaluation_grade: grade, professionals,
      responsible_person: text(input.responsiblePerson, L.person), manager_name: text(input.managerName, L.person),
      branches: text(input.branches, L.branches), recognition_number: text(input.recognitionNumber, L.recognitionNumber),
    },
  };
}

// 第 6 條：就業服務專業人員「至少」人數（5 人以下 1 人、6 到 10 人 2 人、逾 10 人至少 3 人，之後每逾 10 人再增置 1 人，這裡只算最低的 3 人）。
export function minProfessionalsRequired(staffCount) {
  if (staffCount === '' || staffCount === null || staffCount === undefined) return null;
  const count = Number(staffCount);
  if (!Number.isInteger(count) || count < 0) return null;
  return count <= 5 ? 1 : count <= 10 ? 2 : 3;
}

// 許可證／認可有效期提醒：第 25 條要求屆滿前 30 日內申請換證，所以 30 天內就提醒。回傳 'expired' | 'soon' | null。
export function legalExpiryState(expiresOn, today = new Date()) {
  const raw = text(String(expiresOn || ''), 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const days = Math.floor((Date.parse(`${raw}T00:00:00Z`) - Date.parse(`${today.toISOString().slice(0, 10)}T00:00:00Z`)) / 86400000);
  return days < 0 ? 'expired' : days <= 30 ? 'soon' : null;
}

// 證書到期日：空白代表沒有期限；格式錯誤回傳 undefined。
export function normalizeExpiry(value) {
  const raw = text(value, 10);
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const date = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw ? undefined : raw;
}

export function isCertificateExpired(expiresOn, today = new Date()) {
  const raw = text(String(expiresOn || ''), 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw < today.toISOString().slice(0, 10);
}

// ---- 權限 ----
export function canViewAgencyProfile(principal, agencyId) {
  if (!principal || !validId(agencyId)) return false;
  if (principal.role === 'admin') return true;
  return principal.role === 'agency' && Number(principal.agency_id) === Number(agencyId);
}
export function canManageAgencyProfile(principal, agencyId) {
  if (!canViewAgencyProfile(principal, agencyId)) return false;
  return principal.role === 'admin' || !!principal.is_agency_admin;
}
// 系統管理者要指定 agencyId；仲介一律只能用自己所屬的機構（忽略傳入值）。
export function resolveAgencyId(principal, requested) {
  if (principal?.role === 'admin') return validId(requested) ? Number(requested) : null;
  if (principal?.role === 'agency' && validId(principal.agency_id)) return Number(principal.agency_id);
  return null;
}

// ---- 資料表 ----
const LEGAL_TEXT_COLUMNS = ['responsible_person', 'manager_name', 'evaluation_grade', 'branches', 'recognition_number'];
const LEGAL_DATE_COLUMNS = ['license_issued_on', 'license_expires_on', 'recognition_expires_on', 'notarized_on'];
const LEGAL_NUMBER_COLUMNS = ['paid_in_capital', 'guarantee_amount', 'staff_count'];
const LEGAL_COLUMNS = [...LEGAL_TEXT_COLUMNS, ...LEGAL_DATE_COLUMNS, ...LEGAL_NUMBER_COLUMNS, 'professionals'];
const LEGAL_SELECT = [...LEGAL_TEXT_COLUMNS, ...LEGAL_DATE_COLUMNS.map(c => `to_char(${c},'YYYY-MM-DD') AS ${c}`), ...LEGAL_NUMBER_COLUMNS.map(c => `${c}::float8 AS ${c}`), 'professionals'].join(',');
const LEGAL_EMPTY = Object.fromEntries(LEGAL_COLUMNS.map(c => [c, LEGAL_TEXT_COLUMNS.includes(c) ? '' : c === 'professionals' ? [] : null]));
export function ensureAgencyProfileSchema(db) { return migrateOnce('agency-profile', () => migrateAgencyProfileSchema(db)); }
async function migrateAgencyProfileSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS hr_agency_profiles (
    agency_id BIGINT PRIMARY KEY REFERENCES hr_agencies(id) ON DELETE CASCADE,
    contact_person TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    license_number TEXT NOT NULL DEFAULT '',
    business_id TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query("ALTER TABLE hr_agency_profiles ADD COLUMN IF NOT EXISTS business_id TEXT NOT NULL DEFAULT ''");
  // 法定資格欄位（私立就業服務機構許可及管理辦法）：全部選填。
  for (const column of LEGAL_TEXT_COLUMNS) await db.query(`ALTER TABLE hr_agency_profiles ADD COLUMN IF NOT EXISTS ${column} TEXT NOT NULL DEFAULT ''`);
  for (const column of LEGAL_DATE_COLUMNS) await db.query(`ALTER TABLE hr_agency_profiles ADD COLUMN IF NOT EXISTS ${column} DATE`);
  for (const column of LEGAL_NUMBER_COLUMNS) await db.query(`ALTER TABLE hr_agency_profiles ADD COLUMN IF NOT EXISTS ${column} BIGINT`);
  await db.query("ALTER TABLE hr_agency_profiles ADD COLUMN IF NOT EXISTS professionals JSONB NOT NULL DEFAULT '[]'::jsonb");
  await db.query(`CREATE TABLE IF NOT EXISTS hr_agency_certificates (
    id BIGSERIAL PRIMARY KEY,
    agency_id BIGINT NOT NULL REFERENCES hr_agencies(id) ON DELETE CASCADE,
    cert_type TEXT NOT NULL DEFAULT 'license',
    original_filename TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    iv BYTEA NOT NULL,
    auth_tag BYTEA NOT NULL,
    encrypted_data BYTEA NOT NULL,
    expires_on DATE,
    note TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS hr_agency_certificates_agency ON hr_agency_certificates(agency_id, created_at DESC)');
}

// ---- 讀取 ----
export async function readAgencyProfile(db, agencyId) {
  const agency = (await db.query('SELECT id,name,agency_type,country FROM hr_agencies WHERE id=$1', [agencyId])).rows?.[0];
  if (!agency) return null;
  const profile = (await db.query(`SELECT contact_person,phone,email,address,license_number,business_id,${LEGAL_SELECT},updated_by,updated_at FROM hr_agency_profiles WHERE agency_id=$1`, [agencyId])).rows?.[0]
    || { contact_person: '', phone: '', email: '', address: '', license_number: '', business_id: '', ...LEGAL_EMPTY, updated_by: '', updated_at: null };
  const certificates = (await db.query(`SELECT id,cert_type,original_filename,content_type,size_bytes,to_char(expires_on,'YYYY-MM-DD') AS expires_on,note,uploaded_by,created_at
    FROM hr_agency_certificates WHERE agency_id=$1 ORDER BY created_at DESC,id DESC`, [agencyId])).rows || [];
  return { agency, profile, certificates };
}

// 工作起點用：新機構還缺哪些基本資料（聯絡人、電話、至少一張證書）。回傳代碼陣列，空陣列代表已完整。
export function agencyProfileMissing(record) {
  if (!record) return [];
  const missing = [];
  if (!String(record.profile?.contact_person || '').trim()) missing.push('contactPerson');
  if (!String(record.profile?.phone || '').trim()) missing.push('phone');
  if (!(record.certificates || []).length) missing.push('certificate');
  return missing;
}

// ---- 寫入（單一交易）----
// 回傳 { ok:true } 或 { error: code }。名稱重複（hr_agencies 的 UNIQUE(name, agency_type)）轉成 name_taken。
export async function saveAgencyProfile(pool, agencyId, value, actor = '') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query('UPDATE hr_agencies SET name=$2,country=$3,updated_at=NOW() WHERE id=$1 RETURNING id', [agencyId, value.name, value.country]);
    if (!(updated.rows?.length ?? updated.rowCount)) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
    const legalValues = LEGAL_COLUMNS.map(column => {
      const raw = value[column];
      if (column === 'professionals') return JSON.stringify(Array.isArray(raw) ? raw : []);
      return raw === undefined ? LEGAL_EMPTY[column] : raw;
    });
    const legalParams = LEGAL_COLUMNS.map((column, index) => column === 'professionals' ? `$${index + 9}::jsonb` : `$${index + 9}`);
    await client.query(`INSERT INTO hr_agency_profiles(agency_id,contact_person,phone,email,address,license_number,business_id,updated_by,${LEGAL_COLUMNS.join(',')},updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,${legalParams.join(',')},NOW())
      ON CONFLICT(agency_id) DO UPDATE SET contact_person=EXCLUDED.contact_person,phone=EXCLUDED.phone,email=EXCLUDED.email,
        address=EXCLUDED.address,license_number=EXCLUDED.license_number,business_id=EXCLUDED.business_id,updated_by=EXCLUDED.updated_by,
        ${LEGAL_COLUMNS.map(column => `${column}=EXCLUDED.${column}`).join(',')},updated_at=NOW()`,
    [agencyId, value.contact_person, value.phone, value.email, value.address, value.license_number, value.business_id || '', String(actor || '').slice(0, 254), ...legalValues]);
    await client.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error?.code === '23505') return { error: 'name_taken' };
    throw error;
  } finally {
    client.release();
  }
}

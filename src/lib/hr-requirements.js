// 工作者必要文件清單，以及「依履歷判斷哪些條件式文件適用」的規則。
// 純函式（不碰資料庫），方便單獨測試；資料庫相關的小工具放在檔案後半段。

// 看護相關職業才需要 CAV／NC2 TESDA（依實務作業文件：家庭幫傭與看護）。
export const CARE_JOB_TYPES = ['家庭看護', '機構看護工', '家庭幫傭'];
const CAV_APPLICABILITY = '看護相關職業（家庭看護、機構看護工、家庭幫傭）';

// 出生逾10年補登證明：履歷看不出來，要看 PSA 出生證明上有沒有「Late Registration」（OCR 預檢讀到就自動改為適用）。
export const LATE_BIRTH_NAME = '出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）';
const LATE_BIRTH_APPLICABILITY = '出生登記逾10年補登者'; // 沿用原本的文字（資料庫與英文翻譯都已有）
// TDOS（Post-Arrival Orientation Seminar — In Taiwan）是進度項目（tdos 步驟），不是必要文件；辦簽證之前要先完成。
export const TDOS_NAME = 'TDOS（Post-Arrival Orientation Seminar — In Taiwan）';
// 舊護照不用收（只收新護照）。
export const RETIRED_DOCUMENT_NAMES = ['舊護照'];

// [文件名稱, 適用條件說明（空字串 = 一律適用）, 選項]
// 選項 { required: false } = 選填文件：簽證、OEC、合約掃描檔由仲介上傳存檔，不列入「必要文件」進度。
export const WORKER_DOCUMENTS = [
  ['新護照', ''], ['ARC', '曾在台灣工作者'],
  ['國民身分證（EgovPH下載）', ''], ['PSA出生證明（附收據）', ''],
  ['PSA結婚證明（附收據）', '已婚者'], ['子女PSA出生證明（附收據）', '有子女者'],
  ['PSA CENOMAR', '未婚者'], ['CAV／NC2 TESDA', CAV_APPLICABILITY], ['NBI（確認有效期限）', ''],
  ['E-registration（建立線上資料）', ''], ['PEOS', ''], ['照片（2x2 16張及護照尺寸2張）', ''],
  ['Voter ID／Voter Certificate', ''], ['SSS contribution', ''], ['體檢 Medical', ''],
  ['LCR Form 1-A', ''], ['DMW Info Sheet', '曾在海外工作者'],
  ['Health Card', '曾在台灣工作者'], ['BOI旅行紀錄（單身及已婚）', ''],
  ['出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）', LATE_BIRTH_APPLICABILITY], ['TIN ID', ''],
  ['外國人入國工作費用及工資切結書', ''],
  ['合約 Contract（掃描檔）', '', { required: false }], ['簽證 Visa', '', { required: false }], ['OEC 出國認證', '', { required: false }],
];
const OPTIONAL_DOCUMENTS = new Set(WORKER_DOCUMENTS.filter(([, , options]) => options?.required === false).map(([name]) => name));

export const WORKER_DOCUMENT_NAMES = WORKER_DOCUMENTS.map(([name]) => name);

// 每種文件的固定代碼（存在 hr_document_types.key 與 hr_worker_documents.type_key）。
// 顯示名稱以後可以改字，代碼不變，資料就不會因為改名而對不上。代碼一旦上線就不要再改。
export const WORKER_DOCUMENT_KEYS = {
  '新護照': 'passport_new', 'ARC': 'arc',
  '國民身分證（EgovPH下載）': 'national_id', 'PSA出生證明（附收據）': 'psa_birth',
  'PSA結婚證明（附收據）': 'psa_marriage', '子女PSA出生證明（附收據）': 'psa_child_birth',
  'PSA CENOMAR': 'psa_cenomar', 'CAV／NC2 TESDA': 'tesda_nc2', 'NBI（確認有效期限）': 'nbi_clearance',
  'E-registration（建立線上資料）': 'e_registration', 'PEOS': 'peos', '照片（2x2 16張及護照尺寸2張）': 'photos',
  'Voter ID／Voter Certificate': 'voter_id', 'SSS contribution': 'sss_contribution', '體檢 Medical': 'medical',
  'LCR Form 1-A': 'lcr_form_1a', 'DMW Info Sheet': 'dmw_info_sheet',
  'Health Card': 'health_card', 'BOI旅行紀錄（單身及已婚）': 'boi_travel_record',
  '出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）': 'late_birth_registration', 'TIN ID': 'tin_id',
  '外國人入國工作費用及工資切結書': 'wage_affidavit',
  '合約 Contract（掃描檔）': 'contract', '簽證 Visa': 'visa', 'OEC 出國認證': 'oec',
};

// hr_document_types 的內容（由程式維護，啟動時同步）。
export const WORKER_DOCUMENT_TYPES = WORKER_DOCUMENTS.map(([name, applicability, options], index) => ({
  key: WORKER_DOCUMENT_KEYS[name], name, applicability, required: options?.required !== false, sortOrder: index + 1,
}));

// 初步文件審核：LCR Form 1-A、PSA 出生證明、護照三項中，任兩項核准就算通過（三取二），之後即可安排訓練。
// 體檢本身（「體檢 Medical」）絕不能放這裡，否則會互相卡死。
export const ENTRY_GATE_DOCUMENTS = ['LCR Form 1-A', 'PSA出生證明（附收據）', '新護照'];
export const ENTRY_GATE_REQUIRED = 2;
const ENTRY_GATE_SET = new Set(ENTRY_GATE_DOCUMENTS);

// 初審是否「尚未通過」。documents: [{ entry_gate, applicable, status }]
// 適用的初審文件少於 2 項時（例如管理者標示不適用），只要求把剩下的都核准。
export function isEntryGateClosed(documents) {
  const gate = (documents || []).filter(doc => doc.entry_gate && doc.applicable);
  return gate.filter(doc => doc.status === 'approved').length < Math.min(ENTRY_GATE_REQUIRED, gate.length);
}

// 同一個判斷的 SQL 版本（純量子查詢，回傳 boolean）；workerRef 例如 'c.worker_id'。
export const entryGateClosedSql = workerRef => `(SELECT COUNT(*) FILTER (WHERE g.status='approved') < LEAST(${ENTRY_GATE_REQUIRED}, COUNT(*))
  FROM hr_worker_documents g WHERE g.worker_id=${workerRef} AND g.entry_gate AND g.applicable)`;

const text = value => String(value ?? '').trim();
const isYes = value => /^(是|yes|y|true)$/i.test(text(value));
const TAIWAN_PATTERN = /taiwan|taipei|taoyuan|taichung|tainan|kaohsiung|hsinchu|台灣|臺灣|台北|臺北|桃園|台中|臺中|台南|臺南|高雄|新竹/i;

function overseasRows(profile) {
  return Array.isArray(profile.overseasExperiences)
    ? profile.overseasExperiences.filter(row => row && typeof row === 'object'
        && [row.workplace, row.period, row.title, row.content].some(field => text(field)))
    : [];
}

// 依履歷（與工作意向）判斷 7 項可推導的條件式文件是否適用。
// 資料不足（欄位空白、選了「有伴侶」）時一律回傳 false，維持原本「預設不適用，由仲介覆核」的行為。
// 「出生逾10年補登證明」無法從履歷推導：預設不適用，PSA 出生證明預檢讀到 Late Registration 時才改為適用（markLateBirthRegistration）。
// jobPreference 是工人的工作意向（hr_workers.job_preference）；還沒填的時候 CAV 維持「適用」，避免漏收文件。
export function deriveApplicability(resumeProfile, jobPreference = '') {
  const profile = resumeProfile && typeof resumeProfile === 'object' && !Array.isArray(resumeProfile) ? resumeProfile : {};
  const marital = text(profile.maritalStatus);
  const childCount = Number.parseInt(text(profile.numberOfChildren), 10);
  const hasChildren = Number.isFinite(childCount) ? childCount > 0 : Boolean(text(profile.childrenAges));
  const rows = overseasRows(profile);
  const legacyDetails = text(profile.overseasWorkDetails);
  const taiwanText = [...rows.flatMap(row => [row.workplace, row.period, row.title, row.content]), legacyDetails].map(text).join(' ');
  const workedInTaiwan = TAIWAN_PATTERN.test(taiwanText);
  const workedAbroad = workedInTaiwan || isYes(profile.workedAbroad) || rows.length > 0 || Boolean(legacyDetails);
  const job = text(jobPreference);
  return {
    'CAV／NC2 TESDA': job ? CARE_JOB_TYPES.includes(job) : true,
    'ARC': workedInTaiwan,
    'Health Card': workedInTaiwan,
    'DMW Info Sheet': workedAbroad,
    'PSA結婚證明（附收據）': /已結婚|married/i.test(marital),
    '子女PSA出生證明（附收據）': hasChildren,
    'PSA CENOMAR': /單身|未婚|single/i.test(marital),
    '出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）': false,
  };
}

// 建案時用：回傳每項文件各自的「是否適用」「是否必要」與「是否為初審文件」。
export function buildRequirementRows(resumeProfile, jobPreference = '') {
  const derived = deriveApplicability(resumeProfile, jobPreference);
  return WORKER_DOCUMENTS.map(([name, applicability]) => {
    const applicable = applicability ? derived[name] === true : true;
    const required = !OPTIONAL_DOCUMENTS.has(name);
    return { name, applicability, applicable, required, entryGate: required && applicable && ENTRY_GATE_SET.has(name) };
  });
}

// ---- 案件專屬要求（證照）規則 ----
// 文件（護照、PSA…）屬於工人，與案件無關；案件只會因為職類多出「必備證照」，
// 例如看護案件需要 Caregiving NC2。工人還沒有證照時，用取證進度追蹤。
export const CASE_CERTIFICATION_RULES = {
  '家庭看護': ['Caregiving NC2'],
  '機構看護工': ['Caregiving NC2'],
};

// 取證進度：未開始 → 訓練中 → 考照中 → 已取得
export const CERTIFICATION_STATUSES = ['not_started', 'training', 'assessment', 'obtained'];

export function certificationNamesForJobType(jobType) {
  return CASE_CERTIFICATION_RULES[text(jobType)] || [];
}

// ---- 資料庫小工具（runner 可以是 pool 或 transaction 的 client，只要有 .query）----

// 工人建立時就建立完整文件清單；適用性依履歷與工作意向預設。已存在的文件不會被動到。
// 沒有明確傳入 jobPreference 時，由資料庫讀取這位工人目前的工作意向。
export async function insertWorkerDocuments(runner, workerId, resumeProfile, jobPreference) {
  const job = jobPreference === undefined
    ? (await runner.query('SELECT job_preference FROM hr_workers WHERE id=$1', [workerId])).rows[0]?.job_preference
    : jobPreference;
  const rows = buildRequirementRows(resumeProfile, job);
  await runner.query(`INSERT INTO hr_worker_documents(worker_id,name,required,entry_gate,applicability,applicable,applicability_source)
    VALUES ${rows.map((_, index) => `($1,$${index * 5 + 2},$${index * 5 + 3}::boolean,$${index * 5 + 4}::boolean,$${index * 5 + 5},$${index * 5 + 6}::boolean,'auto')`).join(',')}
    ON CONFLICT(worker_id,name) DO NOTHING`,
  [workerId, ...rows.flatMap(row => [row.name, row.required, row.entryGate, row.applicability, row.applicable])]);
}

// 替「還缺文件列」的工人補齊清單（舊資料、之後新增的文件種類、漏掉的建立入口都靠這個補）。
export async function backfillWorkerDocuments(runner) {
  const missing = await runner.query(`SELECT w.id,w.resume_profile FROM hr_workers w
    WHERE (SELECT count(*) FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.name=ANY($1::text[]))<$2`,
  [WORKER_DOCUMENT_NAMES, WORKER_DOCUMENT_NAMES.length]);
  for (const row of missing.rows) await insertWorkerDocuments(runner, row.id, row.resume_profile);
  return missing.rows.length;
}

// 履歷更新後，重新套用「仍是自動判斷、且尚未收件」的文件適用性。
// 仲介手動調整過（applicability_source='manual'）或已經有人上傳／審核的文件不會被動到。
// 回傳是否有任何文件變動，呼叫端再重算該工人所有案件的階段。
export async function syncWorkerDocuments(runner, workerId, { includeManual = false } = {}) {
  const worker = await runner.query('SELECT resume_profile,job_preference FROM hr_workers WHERE id=$1', [workerId]);
  if (!worker.rows.length) return false;
  const derived = deriveApplicability(worker.rows[0].resume_profile, worker.rows[0].job_preference);
  let changed = false;
  for (const [name, applicability] of WORKER_DOCUMENTS) {
    // 補登證明由 PSA 預檢決定，不跟履歷走，這裡不能把它改回不適用。
    if (!applicability || name === LATE_BIRTH_NAME) continue;
    const result = await runner.query(`UPDATE hr_worker_documents SET applicable=$3,applicability_source='auto',updated_at=NOW()
      WHERE worker_id=$1 AND name=$2 AND (applicability_source='auto' OR $4::boolean) AND status='missing'
        AND applicable IS DISTINCT FROM $3::boolean RETURNING id`, [workerId, name, derived[name] === true, includeManual]);
    if (result.rows.length) changed = true;
  }
  return changed;
}

// PSA 出生證明上有 Late Registration → 這位工人需要補登證明。
// 仲介手動標示過（applicability_source='manual'）或已經收件的不動。回傳是否有變動，呼叫端再重算案件階段。
export async function markLateBirthRegistration(runner, workerId) {
  const result = await runner.query(`UPDATE hr_worker_documents SET applicable=TRUE,applicability_source='auto',updated_at=NOW()
    WHERE worker_id=$1 AND name=$2 AND applicability_source='auto' AND status='missing' AND applicable=FALSE RETURNING id`, [workerId, LATE_BIRTH_NAME]);
  return result.rows.length > 0;
}

// 建案時依職類建立必備證照列。
export async function insertCaseCertifications(runner, caseId, jobType) {
  for (const name of certificationNamesForJobType(jobType)) {
    await runner.query(`INSERT INTO hr_case_certifications(case_id,name) VALUES($1,$2) ON CONFLICT(case_id,name) DO NOTHING`, [caseId, name]);
  }
}

// 補齊既有案件缺少的證照列。
export async function backfillCaseCertifications(runner) {
  const cases = await runner.query("SELECT id,job_type FROM hr_cases WHERE job_type=ANY($1::text[])", [Object.keys(CASE_CERTIFICATION_RULES)]);
  for (const row of cases.rows) await insertCaseCertifications(runner, row.id, row.job_type);
}

// ---- 訓練中心證照 → 案件必備證照對照（第 10 項）----
// TC 證照是自由文字，案件必備證照是固定名稱（目前只有 Caregiving NC2）。
// 對照規則：文字含 Caregiving／Caregiver／看護／照顧服務員，或 NC2／NC II／CAV 關鍵字 → Caregiving NC2；
// 但明顯是其他職類的 NC2（烹飪、焊接、家政…）且沒有看護關鍵字時不對照，避免亂推。對不到回傳 null。
// 英文關鍵字大小寫不敏感（i flag）：證照名只有 Caregiving／Caregiver（不含 NC2／CAV）也要對得到。
const CAREGIVING_KEYWORDS = /care[\s-]?giving|care[\s-]?giver|看護|照顧服務|照护/i;
const NC2_KEYWORDS = /nc[\s_-]?(2|ii)\b|\bcav\b/i;
const OTHER_TRADE_KEYWORDS = /cookery|welding|housekeeping|bread|pastry|electrical|plumbing|carpentry|masonry|barista|food and beverage|tourism|computer|electronics|automotive|smaw|烹飪|焊接|家政|烘焙|水電|木工|泥作|餐飲|觀光|電腦|電子|汽修/i;
export function matchCaseCertificationName(tcCertificationName) {
  const name = text(tcCertificationName);
  if (!name) return null;
  if (CAREGIVING_KEYWORDS.test(name)) return 'Caregiving NC2';
  if (OTHER_TRADE_KEYWORDS.test(name)) return null;
  if (NC2_KEYWORDS.test(name)) return 'Caregiving NC2';
  return null;
}

const CERTIFICATION_RANK = Object.fromEntries(CERTIFICATION_STATUSES.map((status, index) => [status, index]));

// 批次 issued／送件或 CAV 核准時，自動推進這位工人未結案案件的必備證照（只往前，不退回手動設定較後面的狀態）。
// certificationNames：訓練中心證照名稱陣列（自由文字，經 matchCaseCertificationName 對照；對不到不推）。
// cavApproved：CAV／NC2 TESDA 文件已核准 → Caregiving NC2 直接已取得。
// stage：要推進到的狀態（'training'／'assessment'／'obtained'，預設 obtained）。
// runner 可以是 pool、transaction client（.query 回 {rows}）或回傳 rows 陣列的 run 函式。
// 回傳實際被推進的證照列數；呼叫端負責之後重算案件階段。
export async function advanceCaseCertificationsFromTraining(runner, workerId, { certificationNames = [], cavApproved = false, stage = 'obtained', source = 'system' } = {}) {
  const targetRank = CERTIFICATION_RANK[stage];
  if (targetRank === undefined || !workerId) return 0;
  const matched = new Set((certificationNames || []).map(matchCaseCertificationName).filter(Boolean));
  if (cavApproved) matched.add('Caregiving NC2');
  if (!matched.size) return 0;
  const query = typeof runner === 'function' ? runner : (sql, params) => runner.query(sql, params);
  const rowsOf = result => (Array.isArray(result) ? result : result.rows || []);
  const rows = rowsOf(await query(`SELECT k.id,k.name,k.status FROM hr_case_certifications k
    JOIN hr_cases c ON c.id=k.case_id WHERE c.worker_id=$1 AND c.status<>'closed'`, [workerId]));
  let advanced = 0;
  for (const row of rows) {
    if (!matched.has(row.name)) continue;
    if ((CERTIFICATION_RANK[row.status] ?? 0) >= targetRank) continue;
    await query('UPDATE hr_case_certifications SET status=$2,updated_by=$3,updated_at=NOW() WHERE id=$1', [row.id, stage, source]);
    advanced += 1;
  }
  return advanced;
}

// 辦簽證之前要先完成 TDOS 進度：簽證步驟要填開始日或完成日（新設定或改日期）時，TDOS 步驟必須有完成日期。
// 只改備註、或日期原本就存在（舊資料）不受影響。
// runner 只要有 .query。回傳錯誤訊息，可以辦就回傳 null。
export const TDOS_REQUIRED_MESSAGE = '辦簽證之前要先完成 TDOS：請先在進度安排填寫「TDOS」完成日期，再填寫簽證日期。';
export async function visaStepBlockedByTdos(runner, workerId, stepKey, startedOn, completedOn) {
  if (stepKey !== 'visa' || (!startedOn && !completedOn)) return null;
  const current = (await runner.query("SELECT started_on,completed_on FROM hr_worker_progress_steps WHERE worker_id=$1 AND step_key='visa'", [workerId])).rows[0];
  const same = value => String(value || '').slice(0, 10);
  const changed = (startedOn && same(startedOn) !== same(current?.started_on)) || (completedOn && same(completedOn) !== same(current?.completed_on));
  if (!changed) return null;
  const done = await runner.query("SELECT 1 FROM hr_worker_progress_steps WHERE worker_id=$1 AND step_key='tdos' AND completed_on IS NOT NULL", [workerId]);
  return done.rows.length ? null : TDOS_REQUIRED_MESSAGE;
}

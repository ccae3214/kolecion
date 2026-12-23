// 學員報名及同意書的資料庫操作。規則、文字與驗證在 hr-student-consent.js。每個操作回傳 { status, body }。
import { migrateOnce } from './migrate-once.js';
import { CONSENT_ERRORS, FORM_CODE, FORM_VERSION, consentPrefill, consentViewer, normalizeConsentInput, normalizeSignatureImage } from './hr-student-consent.js';

const fail = (status, code) => ({ status, body: { error: CONSENT_ERRORS[code] || code, code } });

export function ensureStudentConsentSchema(db) { return migrateOnce('student-consent', () => migrateStudentConsentSchema(db)); }

async function migrateStudentConsentSchema(db) {
  // 一位工作者對同一版表單只有一筆；簽署後不提供修改或刪除（只會隨工作者資料一起刪除）。
  await db.query(`CREATE TABLE IF NOT EXISTS hr_worker_consents (
    id BIGSERIAL PRIMARY KEY,
    worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
    form_code TEXT NOT NULL,
    form_version TEXT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    signature_name TEXT NOT NULL,
    signature_image TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'en',
    signed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(worker_id, form_code, form_version)
  )`);
}

const RECORD_COLUMNS = 'c.id,c.worker_id,c.form_code,c.form_version,c.data,c.signature_name,c.signature_image,c.lang,c.signed_at';

async function findRecord(db, workerId) {
  const found = await db.query(`SELECT ${RECORD_COLUMNS} FROM hr_worker_consents c WHERE c.worker_id=$1 AND c.form_code=$2 AND c.form_version=$3`, [workerId, FORM_CODE, FORM_VERSION]);
  const record = found.rows?.[0] || null;
  if (record) record.signature_image = normalizeSignatureImage(record.signature_image);
  return record;
}

// 工作者：自己的同意書（已簽署的內容，或尚未簽署時的預填資料）。管理者：查全部；
// 訓練中心（含子帳號）：只能查在本中心班別報名的學員，清單與單筆（含簽名圖）都以報名關係限定，跨中心 403。
export async function readConsent(db, principal, workerId) {
  const viewer = consentViewer(principal);
  if (!viewer) return fail(403, 'forbidden');
  if (viewer.kind === 'worker') {
    const worker = (await db.query('SELECT id,name,phone,email,resume_profile FROM hr_workers WHERE id=$1', [viewer.workerId])).rows?.[0];
    if (!worker) return fail(404, 'worker_not_found');
    const record = await findRecord(db, viewer.workerId);
    // 已報名課程預勾：只查工作者自己的報名（worker_id 一律用 principal 的）。
    // 訓練中心資料表還沒建好（全新資料庫）時查不到就當沒報名，不擋同意書讀取。
    let enrolledCourseNames = [];
    if (!record) {
      try {
        const rows = (await db.query(`SELECT co.name AS course_name FROM hr_tc_enrollments en
          JOIN hr_tc_classes cl ON cl.id=en.class_id JOIN hr_tc_courses co ON co.id=cl.course_id
          WHERE en.worker_id=$1 ORDER BY en.id`, [viewer.workerId])).rows || [];
        enrolledCourseNames = rows.map(row => row.course_name).filter(Boolean);
      } catch { enrolledCourseNames = []; }
    }
    return { status: 200, body: { formCode: FORM_CODE, formVersion: FORM_VERSION, record, prefill: record ? null : consentPrefill(worker, { enrolledCourseNames }), canSign: !record } };
  }
  // 訓練中心範圍：學員必須在本中心班別報名（EXISTS，不因多筆報名重複列出）。
  const centerScope = viewer.centerId
    ? ` AND EXISTS(SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
        WHERE en.worker_id=c.worker_id AND cl.center_id=$2)` : '';
  if (workerId === undefined || workerId === null || workerId === '') {
    const rows = (await db.query(`SELECT c.id,c.worker_id,w.name AS worker_name,c.form_version,c.signed_at
        FROM hr_worker_consents c JOIN hr_workers w ON w.id=c.worker_id WHERE c.form_code=$1${centerScope} ORDER BY c.signed_at DESC LIMIT 1000`,
    viewer.centerId ? [FORM_CODE, viewer.centerId] : [FORM_CODE])).rows || [];
    return { status: 200, body: { formCode: FORM_CODE, formVersion: FORM_VERSION, signed: rows } };
  }
  if (!/^\d+$/.test(String(workerId)) || Number(workerId) < 1) return fail(400, 'bad_body');
  if (viewer.centerId) {
    const enrolled = (await db.query(`SELECT 1 FROM hr_tc_enrollments en JOIN hr_tc_classes cl ON cl.id=en.class_id
      WHERE en.worker_id=$1 AND cl.center_id=$2 LIMIT 1`, [Number(workerId), viewer.centerId])).rows?.[0];
    if (!enrolled) return fail(403, 'forbidden');
  }
  const record = await findRecord(db, Number(workerId));
  if (!record) return fail(404, 'not_found');
  const worker = (await db.query('SELECT name FROM hr_workers WHERE id=$1', [Number(workerId)])).rows?.[0];
  return { status: 200, body: { formCode: FORM_CODE, formVersion: FORM_VERSION, record, workerName: worker?.name || '' } };
}

// 工作者簽署自己的同意書。已簽過同一版不能再簽（不能改）。
export async function signConsent(db, principal, body) {
  const viewer = consentViewer(principal);
  if (viewer?.kind !== 'worker') return fail(403, 'forbidden');
  const parsed = normalizeConsentInput(body);
  if (parsed.error) return fail(400, parsed.error);
  const worker = (await db.query('SELECT id FROM hr_workers WHERE id=$1', [viewer.workerId])).rows?.[0];
  if (!worker) return fail(404, 'worker_not_found');
  const { data, signatureName, signatureImage, lang } = parsed.value;
  const inserted = await db.query(`INSERT INTO hr_worker_consents(worker_id,form_code,form_version,data,signature_name,signature_image,lang)
      VALUES($1,$2,$3,$4::jsonb,$5,$6,$7) ON CONFLICT(worker_id,form_code,form_version) DO NOTHING RETURNING id,signed_at`,
  [viewer.workerId, FORM_CODE, FORM_VERSION, JSON.stringify(data), signatureName, signatureImage, lang]);
  if (!inserted.rows?.length) return fail(409, 'already_signed');
  return { status: 201, body: { ok: true, id: inserted.rows[0].id, signedAt: inserted.rows[0].signed_at, workerId: viewer.workerId, workerName: data.fullName } };
}

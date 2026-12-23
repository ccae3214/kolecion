// 資料表遷移（CREATE／ALTER、舊資料補欄位）集中在這裡，只在伺服器啟動時跑（見 hr-migrations.js），
// 請求路徑裡的 ensure* 只會等待「已完成」的結果，不會再執行 DDL。每個函式用 migrateOnce 保證每個行程只跑一次。
import pool, { query } from '@/lib/db';
import { migrateOnce } from './migrate-once.js';
import { ensureHrIdentitySchema, migrateHrIdentitySchema } from '@/lib/hr-access';
import { migrateCertificationSchema } from '@/lib/hr-agency-certification-store';
import { migrateWorkerDocuments } from '@/lib/hr-worker-documents-schema';
import { WORKER_PROGRESS_STEPS as APPLICATION_STEPS } from '@/lib/hr-worker-progress';
import { refreshCaseStage as refreshStage } from '@/lib/hr-case-stage';

// 核心資料表：雇主、工作者、案件、文件、聊天、證照…
// 盲點10：整段 core（約 60 支查詢＋巢狀 identity/certification/文件搬移）
// 在同一個 client 的單一交易內執行，中途失敗整段 rollback，不留半套 schema。
// client 由 migration-runner 傳入（已持有 advisory lock）；請求路徑無參數呼叫時
// 自行借 client 開交易，行為與既有呼叫相容。巢狀函式直接執行不走 migrateOnce
// 快取，避免 rollback 後快取誤認已完成；後續 identity/certification step 會再
// 以 migrateOnce 冪等重跑一次並建立快取。
export function ensureSchema(client) {
  return migrateOnce('hr-core', async () => {
    const db = client || await pool.connect();
    try {
      await db.query('BEGIN');
      await migrateCoreSchema(db);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      if (!client) db.release();
    }
  });
}

async function migrateCoreSchema(db) {
    await db.query(`CREATE TABLE IF NOT EXISTS hr_employers (
      id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_workers (
      id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, nationality TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', job_preference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', resume_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query("ALTER TABLE hr_workers ADD COLUMN IF NOT EXISTS resume_profile JSONB NOT NULL DEFAULT '{}'::jsonb");
    await db.query("ALTER TABLE hr_workers ADD COLUMN IF NOT EXISTS taiwan_sim_number TEXT NOT NULL DEFAULT ''");
    await db.query("UPDATE hr_workers SET resume_profile=resume_profile-'familyStatus'-'sourcePdfText' WHERE resume_profile ? 'familyStatus' OR resume_profile ? 'sourcePdfText'");
    await db.query(`UPDATE hr_workers SET resume_profile=jsonb_set(COALESCE(resume_profile,'{}'::jsonb),'{referenceNo}',to_jsonb(
      (CASE WHEN job_preference IN ('家庭看護','家庭幫傭') THEN 'CT' WHEN job_preference='工廠技術工' THEN 'SW' WHEN job_preference='農工' THEN 'FM' WHEN job_preference='機構看護工' THEN 'CG' END)
      || (CASE WHEN lower(resume_profile->>'gender') IN ('male','m','男','男性') THEN 'M' WHEN lower(resume_profile->>'gender') IN ('female','f','女','女性') THEN 'F' END)
      || '-' || (CASE WHEN job_preference IN ('家庭看護','家庭幫傭') THEN '' ELSE $1::text END) || LPAD(id::text,3,'0')
    ),true) WHERE COALESCE(resume_profile->>'referenceNo','') = '' AND job_preference IN ('家庭看護','家庭幫傭','工廠技術工','農工','機構看護工')
      AND lower(resume_profile->>'gender') IN ('male','m','男','男性','female','f','女','女性')`,[String(new Date().getFullYear()).slice(-2)]);
    // 舊的 hr_staff（承辦人）已由 hr_cases.assigned_member_id 取代，表已移到 hr_archive（見 hr-schema-normalize.js）。
    await db.query(`CREATE TABLE IF NOT EXISTS hr_cases (
      id BIGSERIAL PRIMARY KEY, case_number TEXT NOT NULL UNIQUE,
      employer_id BIGINT NOT NULL REFERENCES hr_employers(id), worker_id BIGINT NOT NULL REFERENCES hr_workers(id),
      job_type TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'intake' CHECK (stage IN ('intake','matching','documents','medical_training','application','hired','arrangement','completed')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','on_hold','closed')),
      expected_start_date DATE, notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await migrateHrIdentitySchema(db, { inTransaction: true });
    await db.query('ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS assigned_member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL');
    // 結案時間：文件下載寬限期（結案後 90 天，見 hr-document-access.js）的起點；舊結案案件以 updated_at 回填。
    await db.query('ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ');
    await db.query("UPDATE hr_cases SET closed_at=updated_at WHERE status='closed' AND closed_at IS NULL");
    await db.query(`CREATE TABLE IF NOT EXISTS hr_job_orders (
      id BIGSERIAL PRIMARY KEY, employer_id BIGINT NOT NULL REFERENCES hr_employers(id),
      job_type TEXT NOT NULL DEFAULT '', headcount INTEGER NOT NULL CHECK(headcount>0),
      description TEXT NOT NULL DEFAULT '', expected_start_date DATE, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','filled','cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_job_order_agencies (
      id BIGSERIAL PRIMARY KEY, job_order_id BIGINT NOT NULL REFERENCES hr_job_orders(id) ON DELETE CASCADE,
      taiwan_agency_id BIGINT NOT NULL REFERENCES hr_agencies(id), status TEXT NOT NULL DEFAULT 'sent',
      broker_member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(job_order_id,taiwan_agency_id)
    )`);
    await db.query('ALTER TABLE hr_job_order_agencies ADD COLUMN IF NOT EXISTS broker_member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL');
    // 雇主補充資料（性別、年齡、家庭成員、公司資料）與需求單的被照顧人、月薪。只新增欄位，不改動既有資料。
    await db.query("ALTER TABLE hr_employers ADD COLUMN IF NOT EXISTS employer_profile JSONB NOT NULL DEFAULT '{}'::jsonb");
    await db.query("ALTER TABLE hr_job_orders ADD COLUMN IF NOT EXISTS care_recipient JSONB NOT NULL DEFAULT '{}'::jsonb");
    await db.query('ALTER TABLE hr_job_orders ADD COLUMN IF NOT EXISTS monthly_salary INTEGER');
    // 工作天數（幾個月 + 幾日，最多 36 個月 + 0 日）與發文日（自發文日起 6+3 個月有效期限），皆選填。只新增欄位，不改動既有資料。
    await db.query('ALTER TABLE hr_job_orders ADD COLUMN IF NOT EXISTS work_months INTEGER');
    await db.query('ALTER TABLE hr_job_orders ADD COLUMN IF NOT EXISTS work_days INTEGER');
    await db.query('ALTER TABLE hr_job_orders ADD COLUMN IF NOT EXISTS issue_date DATE');
    await db.query(`CREATE TABLE IF NOT EXISTS hr_job_order_routes (
      id BIGSERIAL PRIMARY KEY, order_agency_id BIGINT NOT NULL REFERENCES hr_job_order_agencies(id) ON DELETE CASCADE,
      philippines_agency_id BIGINT NOT NULL REFERENCES hr_agencies(id), notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(order_agency_id,philippines_agency_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_job_order_candidates (
      id BIGSERIAL PRIMARY KEY, route_id BIGINT NOT NULL REFERENCES hr_job_order_routes(id) ON DELETE CASCADE,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id), proposed_by BIGINT REFERENCES hr_members(id),
      status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','scheduled','passed','rejected')),
      interview_at TIMESTAMPTZ, notes TEXT NOT NULL DEFAULT '', case_id BIGINT UNIQUE REFERENCES hr_cases(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(route_id,worker_id)
    )`);
    // 雇主錄用後付訂金：訂金金額（新臺幣）、付款登記時間與登記人。有登記付款的錄用人選視為「已結單」。只新增欄位，不改動既有資料。
    await db.query('ALTER TABLE hr_job_order_candidates ADD COLUMN IF NOT EXISTS deposit_amount INTEGER CHECK(deposit_amount IS NULL OR deposit_amount>0)');
    await db.query('ALTER TABLE hr_job_order_candidates ADD COLUMN IF NOT EXISTS deposit_paid_at TIMESTAMPTZ');
    await db.query('ALTER TABLE hr_job_order_candidates ADD COLUMN IF NOT EXISTS deposit_recorded_by BIGINT REFERENCES hr_members(id) ON DELETE SET NULL');
    await migrateCertificationSchema(db);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_chat_rooms (
      id BIGSERIAL PRIMARY KEY, room_type TEXT NOT NULL CHECK(room_type IN ('agency','case')),
      agency_id BIGINT REFERENCES hr_agencies(id) ON DELETE CASCADE,
      case_id BIGINT REFERENCES hr_cases(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK((room_type='agency' AND agency_id IS NOT NULL AND case_id IS NULL) OR (room_type='case' AND case_id IS NOT NULL AND agency_id IS NULL))
    )`);
    await db.query("CREATE UNIQUE INDEX IF NOT EXISTS hr_chat_rooms_agency_unique ON hr_chat_rooms(agency_id) WHERE room_type='agency'");
    await db.query("CREATE UNIQUE INDEX IF NOT EXISTS hr_chat_rooms_case_unique ON hr_chat_rooms(case_id) WHERE room_type='case'");
    await db.query(`CREATE TABLE IF NOT EXISTS hr_chat_messages (
      id BIGSERIAL PRIMARY KEY, room_id BIGINT NOT NULL REFERENCES hr_chat_rooms(id) ON DELETE CASCADE,
      member_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL,
      sender_key TEXT,
      sender_name TEXT NOT NULL, sender_role TEXT NOT NULL, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 3000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query('CREATE INDEX IF NOT EXISTS hr_chat_messages_room_created ON hr_chat_messages(room_id,created_at DESC,id DESC)');
    await db.query("ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS medical_status TEXT NOT NULL DEFAULT 'not_scheduled'");
    await db.query("ALTER TABLE hr_cases ADD COLUMN IF NOT EXISTS training_status TEXT NOT NULL DEFAULT 'not_scheduled'");
    // 必要文件屬於工作者（hr_worker_documents），案件只有專屬的必備證照（hr_case_certifications）。舊的案件層資料會在這裡自動搬移。
    const documentMigration = await migrateWorkerDocuments(db, { inTransaction: true });
    await db.query(`CREATE TABLE IF NOT EXISTS hr_document_submissions (
      id BIGSERIAL PRIMARY KEY, requirement_id BIGINT NOT NULL REFERENCES hr_worker_documents(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL, filename TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', submitted_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(requirement_id, version_number)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_document_files (
      submission_id BIGINT PRIMARY KEY REFERENCES hr_document_submissions(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL, content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL, iv BYTEA NOT NULL, auth_tag BYTEA NOT NULL, encrypted_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_document_reviews (
      id BIGSERIAL PRIMARY KEY, submission_id BIGINT NOT NULL REFERENCES hr_document_submissions(id) ON DELETE CASCADE,
      decision TEXT NOT NULL CHECK (decision IN ('approved','returned')), reason TEXT NOT NULL DEFAULT '',
      reviewer TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(submission_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_case_tasks (
      id BIGSERIAL PRIMARY KEY, case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE,
      title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('document','medical','training','other')),
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done','blocked')),
      due_date DATE, notes TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_case_activity (
      id BIGSERIAL PRIMARY KEY, case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE,
      actor_email TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_application_steps (
      id BIGSERIAL PRIMARY KEY, case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE,
      step_key TEXT NOT NULL, label TEXT NOT NULL, started_on DATE, completed_on DATE,
      note TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(case_id,step_key)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_case_acknowledgments (
      case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE, ack_key TEXT NOT NULL,
      confirmed_by TEXT NOT NULL DEFAULT '', confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(case_id,ack_key)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS hr_worker_progress_steps (
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      step_key TEXT NOT NULL, started_on DATE, completed_on DATE,
      note TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (worker_id, step_key)
    )`);
    // 簽證類型、OWWA 雇主、機票資訊等「日期以外的欄位」。
    await db.query("ALTER TABLE hr_application_steps ADD COLUMN IF NOT EXISTS detail TEXT NOT NULL DEFAULT ''");
    await db.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS detail TEXT NOT NULL DEFAULT ''");
    // 步驟單一事實來源（第 16 項）：來源標記＋更正墓碑，投影查詢會讀。
    await db.query("ALTER TABLE hr_application_steps ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT ''");
    await db.query("ALTER TABLE hr_application_steps ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ");
    await db.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT ''");
    await db.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ");
    // UMID 已改名 National ID；舊資料改到新 step_key，保留已填日期／備註，讓舊案件與舊工作者不會消失。
    await db.query(`UPDATE hr_application_steps AS n
      SET started_on=COALESCE(n.started_on,u.started_on), completed_on=COALESCE(n.completed_on,u.completed_on),
        note=CASE WHEN n.note='' THEN u.note ELSE n.note END,
        detail=CASE WHEN n.detail='' THEN u.detail ELSE n.detail END,
        updated_by=CASE WHEN n.updated_by='' THEN u.updated_by ELSE n.updated_by END,
        updated_at=GREATEST(n.updated_at,u.updated_at)
      FROM hr_application_steps AS u
      WHERE n.case_id=u.case_id AND n.step_key='national_id' AND u.step_key='umid'`);
    await db.query("UPDATE hr_application_steps SET step_key='national_id', label='National ID' WHERE step_key='umid' AND NOT EXISTS (SELECT 1 FROM hr_application_steps AS n WHERE n.case_id=hr_application_steps.case_id AND n.step_key='national_id')");
    await db.query("UPDATE hr_application_steps SET label='National ID' WHERE step_key='national_id'");
    await db.query("DELETE FROM hr_application_steps WHERE step_key='umid'");
    await db.query(`UPDATE hr_worker_progress_steps AS n
      SET started_on=COALESCE(n.started_on,u.started_on), completed_on=COALESCE(n.completed_on,u.completed_on),
        note=CASE WHEN n.note='' THEN u.note ELSE n.note END,
        detail=CASE WHEN n.detail='' THEN u.detail ELSE n.detail END,
        updated_by=CASE WHEN n.updated_by='' THEN u.updated_by ELSE n.updated_by END,
        updated_at=GREATEST(n.updated_at,u.updated_at)
      FROM hr_worker_progress_steps AS u
      WHERE n.worker_id=u.worker_id AND n.step_key='national_id' AND u.step_key='umid'`);
    await db.query("UPDATE hr_worker_progress_steps SET step_key='national_id' WHERE step_key='umid' AND NOT EXISTS (SELECT 1 FROM hr_worker_progress_steps AS n WHERE n.worker_id=hr_worker_progress_steps.worker_id AND n.step_key='national_id')");
    await db.query("DELETE FROM hr_worker_progress_steps WHERE step_key='umid'");
    await db.query(`CREATE TABLE IF NOT EXISTS hr_worker_health_training (
      worker_id BIGINT PRIMARY KEY REFERENCES hr_workers(id) ON DELETE CASCADE,
      medical_status TEXT NOT NULL DEFAULT 'not_scheduled',
      training_status TEXT NOT NULL DEFAULT 'not_scheduled',
      updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.query(`INSERT INTO hr_application_steps(case_id,step_key,label)
      SELECT c.id,s.step_key,s.label FROM hr_cases c CROSS JOIN (VALUES ${APPLICATION_STEPS.map((_,index)=>`($${index*2+1},$${index*2+2})`).join(',')}) AS s(step_key,label)
      ON CONFLICT(case_id,step_key) DO UPDATE SET label=EXCLUDED.label`, APPLICATION_STEPS.flat());
    // 文件搬到工作者層、或前置文件旗標被修正後，重算受影響案件的階段。
    const staleCases = documentMigration.migrated
      ? await db.query("SELECT id FROM hr_cases WHERE status<>'closed'")
      : await db.query('SELECT id FROM hr_cases WHERE worker_id=ANY($1::bigint[])', [documentMigration.affectedWorkerIds]);
    for (const row of staleCases.rows) await refreshStage(async (sql, params) => (await db.query(sql, params)).rows, row.id);
    await db.query('CREATE INDEX IF NOT EXISTS hr_cases_status_updated ON hr_cases(status, updated_at DESC)');
    await db.query('CREATE INDEX IF NOT EXISTS hr_tasks_case_status ON hr_case_tasks(case_id, status, due_date)');
    await migrateHrIdentitySchema(db, { inTransaction: true });
}

// 聊天室資料表（建立在核心資料表之後）
export function ensureChatSchema() {
  return migrateOnce('hr-chat', async () => {
    await ensureSchema();
    await query("ALTER TABLE hr_chat_rooms DROP CONSTRAINT IF EXISTS hr_chat_rooms_room_type_check");
    await query("ALTER TABLE hr_chat_rooms DROP CONSTRAINT IF EXISTS hr_chat_rooms_check");
    await query("ALTER TABLE hr_chat_rooms ADD COLUMN IF NOT EXISTS direct_key TEXT");
    await query(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='hr_chat_rooms_type_check') THEN ALTER TABLE hr_chat_rooms ADD CONSTRAINT hr_chat_rooms_type_check CHECK((room_type='agency' AND agency_id IS NOT NULL AND case_id IS NULL) OR (room_type='case' AND case_id IS NOT NULL AND agency_id IS NULL) OR (room_type='direct' AND agency_id IS NULL AND case_id IS NULL AND direct_key IS NOT NULL)); END IF; END $$`);
    await query("CREATE UNIQUE INDEX IF NOT EXISTS hr_chat_rooms_direct_unique ON hr_chat_rooms(direct_key) WHERE room_type='direct'");
    // 訓練中心群組聊天室：每個訓練中心（hr_members 裡 role='training_center' 的會員）一個群組；center_id 就是該會員的編號。
    await query("ALTER TABLE hr_chat_rooms ADD COLUMN IF NOT EXISTS center_id BIGINT REFERENCES hr_members(id) ON DELETE CASCADE");
    await query(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='hr_chat_rooms_type_check' AND pg_get_constraintdef(oid) LIKE '%training_center%') THEN ALTER TABLE hr_chat_rooms DROP CONSTRAINT IF EXISTS hr_chat_rooms_type_check; ALTER TABLE hr_chat_rooms ADD CONSTRAINT hr_chat_rooms_type_check CHECK((room_type='agency' AND agency_id IS NOT NULL AND case_id IS NULL AND center_id IS NULL) OR (room_type='case' AND case_id IS NOT NULL AND agency_id IS NULL AND center_id IS NULL) OR (room_type='direct' AND agency_id IS NULL AND case_id IS NULL AND center_id IS NULL AND direct_key IS NOT NULL) OR (room_type='training_center' AND center_id IS NOT NULL AND agency_id IS NULL AND case_id IS NULL)); END IF; END $$`);
    await query("CREATE UNIQUE INDEX IF NOT EXISTS hr_chat_rooms_center_unique ON hr_chat_rooms(center_id) WHERE room_type='training_center'");
    // 發言者識別碼（member:<編號> 或 admin:<email／LINE ID>）：用環境變數登記的管理員沒有會員編號，
    // 只靠 member_id 無法判斷「這是我發的」，自己的氣泡就靠不了右。舊會員訊息直接補上。
    await query("ALTER TABLE hr_chat_messages ADD COLUMN IF NOT EXISTS sender_key TEXT");
    await query("UPDATE hr_chat_messages SET sender_key='member:'||member_id WHERE sender_key IS NULL AND member_id IS NOT NULL");
    await query(`CREATE TABLE IF NOT EXISTS hr_chat_participants (room_id BIGINT NOT NULL REFERENCES hr_chat_rooms(id) ON DELETE CASCADE, participant_key TEXT NOT NULL, member_id BIGINT REFERENCES hr_members(id) ON DELETE CASCADE, display_name TEXT NOT NULL, PRIMARY KEY(room_id,participant_key))`);
    // 系統管理員名錄：用環境變數登記的管理員沒有 hr_members 資料列，登入聊天室時記下名字，其他管理員才找得到他（好友列表）。
    await query(`CREATE TABLE IF NOT EXISTS hr_chat_directory (participant_key TEXT PRIMARY KEY, display_name TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await query(`CREATE TABLE IF NOT EXISTS hr_chat_reads (
      reader_key TEXT NOT NULL,
      room_id BIGINT NOT NULL REFERENCES hr_chat_rooms(id) ON DELETE CASCADE,
      last_read_message_id BIGINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(reader_key,room_id)
    )`);
    // 聊天附件（第四輪第 15 項）：複用文件加密儲存（同一把金鑰、AES-256-GCM），
    // 一則訊息一個附件；下載權限同房間存取（accessibleRoom），不另外放寬。
    await query(`CREATE TABLE IF NOT EXISTS hr_chat_attachments (
      id BIGSERIAL PRIMARY KEY,
      message_id BIGINT NOT NULL UNIQUE REFERENCES hr_chat_messages(id) ON DELETE CASCADE,
      room_id BIGINT NOT NULL REFERENCES hr_chat_rooms(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL, content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL, iv BYTEA NOT NULL, auth_tag BYTEA NOT NULL, encrypted_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await query('CREATE INDEX IF NOT EXISTS hr_chat_attachments_room ON hr_chat_attachments(room_id,id DESC)');
    await query("INSERT INTO hr_chat_rooms(room_type,agency_id) SELECT 'agency',id FROM hr_agencies WHERE active=TRUE ON CONFLICT DO NOTHING");
    await query("INSERT INTO hr_chat_rooms(room_type,case_id) SELECT 'case',id FROM hr_cases ON CONFLICT DO NOTHING");
    await query("INSERT INTO hr_chat_rooms(room_type,center_id) SELECT 'training_center',id FROM hr_members WHERE role='training_center' AND training_center_id IS NULL AND active=TRUE ON CONFLICT DO NOTHING");
  });
}

// LINE 機器人資料表
export function ensureLineSchema() {
  return migrateOnce('line-bot', async () => {
    await ensureHrIdentitySchema();
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_line_webhook_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('processing','completed','failed')),
      attempts INTEGER NOT NULL DEFAULT 1,
      last_error TEXT,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_line_member_settings (
      line_user_id TEXT PRIMARY KEY,
      preferred_language TEXT NOT NULL CHECK (preferred_language IN ('zh','en','tl')),
      rich_menu_role TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('ALTER TABLE hr_line_member_settings ADD COLUMN IF NOT EXISTS rich_menu_role TEXT');
    // 只記錄圖文選單的會員不一定選過語言；語言欄位允許空值（CHECK 對空值不擋）。
    await pool.query('ALTER TABLE hr_line_member_settings ALTER COLUMN preferred_language DROP NOT NULL');
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_line_rich_menus (
      menu_key TEXT PRIMARY KEY,
      rich_menu_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_line_admin_sessions (
      line_user_id TEXT PRIMARY KEY,
      session_data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  });
}

// 工作者進度／健檢訓練資料表
export function ensureWorkerProgressSchema() {
  return migrateOnce('worker-progress', async () => {
    await ensureSchema(); // 先確保既有資料表（工作者、文件、案件…）已建立
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_worker_progress_steps (
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      step_key TEXT NOT NULL, started_on DATE, completed_on DATE,
      note TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (worker_id, step_key)
    )`);
    await pool.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS detail TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_worker_progress_steps ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ");
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_worker_health_training (
      worker_id BIGINT PRIMARY KEY REFERENCES hr_workers(id) ON DELETE CASCADE,
      medical_status TEXT NOT NULL DEFAULT 'not_scheduled',
      training_status TEXT NOT NULL DEFAULT 'not_scheduled',
      updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  });
}

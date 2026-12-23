import pool from '@/lib/db';
import { ensureHrIdentitySchema } from '@/lib/hr-access';
import { migrateOnce } from './migrate-once.js';
import { CREATE_CENTERS_SQL, ADD_PAYMENT_INSTRUCTIONS_SQL } from './hr-training-center-entity.js';
import { migrationWatermarkDone, markMigrationWatermark } from './hr-migration-watermark.js';
import { ensureStudentConsentSchema } from './hr-student-consent-store.js';

// 一次性 migration 水位（第二輪第 2 項，比照 content-refresh）：部署後第一次啟動
// 把存量 backfill／字卡合併再跑最後一次確認補齊，寫水位後之後啟動跳過——
// 重跑會把更正撤銷的取證紀錄復活、字卡合併也可能撞 UNIQUE 讓 API 全掛。
export const FLASHCARD_MERGE_WATERMARK = { key: 'tc-flashcard-merge', version: '2026-12-22-word-key-v1' };
export const CERT_BACKFILL_WATERMARK = { key: 'tc-cert-record-backfill', version: '2026-12-22-five-sources-v1' };
// 第二輪第 14 項：案件 NC2 改唯讀投影前的一次性收斂——存量案件證照補進個人紀錄、
// 案件列狀態重投影一次，之後案件狀態只由個人紀錄投影寫入。
export const CASE_CERT_PROJECTION_WATERMARK = { key: 'tc-case-cert-projection', version: '2026-12-22-readonly-projection-v1' };

// 訓練中心工作區：老師與證照、課程、開班（訓練／考證／取證日期）、證照批次。
// 訓練中心本身是 hr_members 裡 role='training_center' 的會員，所有資料以 center_id 區分。

export function ensureTrainingCenterSchema() {
  return migrateOnce('training-center', async () => {
    await ensureHrIdentitySchema();
    // 中心資料列與繳費方式欄位：定義在 hr-training-center-entity（啟動 migration 也會建），
    // 這裡先保證存在，工作區／學員端查詢 JOIN hr_training_centers 時不依賴啟動順序。冪等。
    await pool.query(CREATE_CENTERS_SQL);
    await pool.query(ADD_PAYMENT_INSTRUCTIONS_SQL);
    // 同意書表先建好：工作區學員清單要 JOIN 簽署狀態（第二輪第 4 項），不依賴啟動順序。
    await ensureStudentConsentSchema(pool);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_certifications (
      id BIGSERIAL PRIMARY KEY,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(center_id, name)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_teachers (
      id BIGSERIAL PRIMARY KEY,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(center_id, name)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_teacher_certifications (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES hr_tc_teachers(id) ON DELETE CASCADE,
      certification_id BIGINT NOT NULL REFERENCES hr_tc_certifications(id) ON DELETE CASCADE,
      certificate_no TEXT NOT NULL DEFAULT '',
      issued_date DATE,
      expires_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(teacher_id, certification_id)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_courses (
      id BIGSERIAL PRIMARY KEY,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      certification_id BIGINT NOT NULL REFERENCES hr_tc_certifications(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      hours INTEGER,
      description TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(center_id, certification_id, name)
    )`);
    // 課程費用（原幣金額）與幣別；舊資料沒有費用就是 NULL，畫面顯示「—」。
    await pool.query('ALTER TABLE hr_tc_courses ADD COLUMN IF NOT EXISTS fee NUMERIC(12,2)');
    await pool.query("ALTER TABLE hr_tc_courses ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'PHP'");
    // 課程單元（課程內容大綱）：每門課程由多個單元組成；name 是中文單元名稱，name_en／topics_en 供英文介面顯示。
    // examples 每行一句，格式「中文 | 拼音 | 英文」。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_course_units (
      id BIGSERIAL PRIMARY KEY,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      course_id BIGINT NOT NULL REFERENCES hr_tc_courses(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      hours INTEGER,
      topics TEXT NOT NULL DEFAULT '',
      topics_en TEXT NOT NULL DEFAULT '',
      examples TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(course_id, name)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_course_units_course ON hr_tc_course_units(course_id, position)');
    // 學習內容：詞彙與對話（每行「中文 | 拼音 | 英文」，對話行首可加 A：／B：）。
    await pool.query("ALTER TABLE hr_tc_course_units ADD COLUMN IF NOT EXISTS vocabulary TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_tc_course_units ADD COLUMN IF NOT EXISTS dialogue TEXT NOT NULL DEFAULT ''");
    // 場合分類（例如「購物與飲食」「職場溝通」）：學習頁依分類分組顯示單元；category_en 供英文介面。
    await pool.query("ALTER TABLE hr_tc_course_units ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_tc_course_units ADD COLUMN IF NOT EXISTS category_en TEXT NOT NULL DEFAULT ''");
    // 工作者的學習進度：讀完（標記）的單元；單元或工作者刪除時一併刪除。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_unit_progress (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      unit_id BIGINT NOT NULL REFERENCES hr_tc_course_units(id) ON DELETE CASCADE,
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(worker_id, unit_id)
    )`);
    // 單元小測驗成績：工作者每送出一次測驗就記一筆（可重複作答），訓練中心用來查看學員的測驗成績。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_quiz_results (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      unit_id BIGINT NOT NULL REFERENCES hr_tc_course_units(id) ON DELETE CASCADE,
      correct INTEGER NOT NULL CHECK (correct >= 0),
      total INTEGER NOT NULL CHECK (total > 0),
      percent INTEGER NOT NULL CHECK (percent BETWEEN 0 AND 100),
      passed BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_quiz_results_worker_unit ON hr_tc_quiz_results(worker_id, unit_id, created_at DESC)');
    // 華語家教字卡進度＋間隔複習排程（每位工作者每張卡一列，card_id 是字卡資料的 id）。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_flashcard_progress (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      card_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('known','review')),
      interval_days INTEGER NOT NULL DEFAULT 1,
      correct_streak INTEGER NOT NULL DEFAULT 0,
      next_review_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(worker_id, card_id)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_flashcard_progress_due ON hr_flashcard_progress(worker_id, next_review_at)');
    // 行程提醒每 30 分鐘掃全站到期字卡（next_review_at <= NOW()），沒有這個索引是全表掃描。
    await pool.query('CREATE INDEX IF NOT EXISTS hr_flashcard_progress_next_review ON hr_flashcard_progress(next_review_at) WHERE next_review_at IS NOT NULL');
    // 字卡雙軌合一：舊 card_id 帶 level 前綴，同一詞多列進度；合併為詞主鍵一列（保留 known/較長間隔）。
    // 水位守衛：只跑一次（新寫入已正規化為詞主鍵，不會再產生前綴列）。
    // DELETE 加 id 決勝：兩列完全相同時保留 id 最小者，否則改名 UPDATE 會撞 UNIQUE。
    // backfill／合併失敗只降級記錄、不擋後面的 DDL：否則出席／催促／繳費回報等欄位
    // 永遠建不起來，訓練中心整頁讀取失敗（2026-12-23 同類事故）。水位不寫，下次再試。
    try {
    if (!await migrationWatermarkDone(pool.query.bind(pool), FLASHCARD_MERGE_WATERMARK.key, FLASHCARD_MERGE_WATERMARK.version)) {
      await pool.query(`DELETE FROM hr_flashcard_progress a USING hr_flashcard_progress b
        WHERE a.worker_id=b.worker_id AND a.id<>b.id
          AND regexp_replace(a.card_id,'^(N1|N2|A1|A2)-','')=regexp_replace(b.card_id,'^(N1|N2|A1|A2)-','')
          AND ((CASE WHEN b.status='known' THEN 1 ELSE 0 END, b.interval_days, b.correct_streak, b.updated_at)
            > (CASE WHEN a.status='known' THEN 1 ELSE 0 END, a.interval_days, a.correct_streak, a.updated_at)
            OR ((CASE WHEN b.status='known' THEN 1 ELSE 0 END, b.interval_days, b.correct_streak, b.updated_at)
              = (CASE WHEN a.status='known' THEN 1 ELSE 0 END, a.interval_days, a.correct_streak, a.updated_at)
              AND b.id < a.id))`);
      await pool.query(`UPDATE hr_flashcard_progress SET card_id=regexp_replace(card_id,'^(N1|N2|A1|A2)-','')
        WHERE card_id ~ '^(N1|N2|A1|A2)-'`);
      await markMigrationWatermark(pool.query.bind(pool), FLASHCARD_MERGE_WATERMARK.key, FLASHCARD_MERGE_WATERMARK.version);
    }
    } catch (error) { console.error('hr_tc_flashcard_merge_failed', error?.code || error?.name || 'Error', error?.message || ''); }
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_learning_activity (
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      activity_date DATE NOT NULL,
      kind TEXT NOT NULL DEFAULT 'study',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(worker_id, activity_date)
    )`);
    // 最近開啟/觀看的單元：學員有在學但還沒標記完成時，訓練中心也看得到學到哪。
    await pool.query('ALTER TABLE hr_learning_activity ADD COLUMN IF NOT EXISTS last_unit_id BIGINT REFERENCES hr_tc_course_units(id) ON DELETE SET NULL');
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_classes (
      id BIGSERIAL PRIMARY KEY,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      certification_id BIGINT NOT NULL REFERENCES hr_tc_certifications(id) ON DELETE RESTRICT,
      course_id BIGINT NOT NULL REFERENCES hr_tc_courses(id) ON DELETE RESTRICT,
      teacher_id BIGINT REFERENCES hr_tc_teachers(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      training_start_date DATE NOT NULL,
      training_end_date DATE NOT NULL,
      exam_date DATE,
      exam_location TEXT NOT NULL DEFAULT '',
      certificate_issue_date DATE,
      capacity INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(center_id, name)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_batches (
      id BIGSERIAL PRIMARY KEY,
      class_id BIGINT NOT NULL REFERENCES hr_tc_classes(id) ON DELETE CASCADE,
      batch_no TEXT NOT NULL,
      applied_date DATE,
      student_count INTEGER,
      status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing','submitted','issued')),
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(class_id, batch_no)
    )`);
    // 工作者報名班別：工作者頁面的訓練課程與日期提醒由此關聯產生。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_enrollments (
      id BIGSERIAL PRIMARY KEY,
      class_id BIGINT NOT NULL REFERENCES hr_tc_classes(id) ON DELETE CASCADE,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(class_id, worker_id)
    )`);
    // 學費收費紀錄（Kolecion 管理者記錄）：沒收到錢（unpaid）的學員不能進入學習頁；舊報名預設為未收費。
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid'");
    await pool.query("DO $$ BEGIN ALTER TABLE hr_tc_enrollments ADD CONSTRAINT hr_tc_enrollments_payment_status_check CHECK (payment_status IN ('unpaid','paid')); EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    await pool.query('ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12,2)');
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_currency TEXT NOT NULL DEFAULT 'PHP'");
    await pool.query('ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS paid_date DATE');
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_note TEXT NOT NULL DEFAULT ''");
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_enrollments_worker ON hr_tc_enrollments(worker_id)');
    // 班級名單／聊天室存取都以 class_id 查報名（第四輪第 6 項補索引）。
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_enrollments_class ON hr_tc_enrollments(class_id, worker_id)');
    // 催促紀錄：訓練中心一鍵推播提醒落後學員（lagging）或催繳學費（tuition）時記一筆，
    // 畫面顯示已催次數與上次催促時間；報名取消時一併刪除。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_nudges (
      id BIGSERIAL PRIMARY KEY,
      enrollment_id BIGINT NOT NULL REFERENCES hr_tc_enrollments(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('lagging','tuition','consent','documents')),
      actor_member_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_nudges_enrollment ON hr_tc_nudges(enrollment_id, kind, created_at DESC)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_classes_center ON hr_tc_classes(center_id, training_start_date)');
    // 批次綁學員名單（第 8 項）：has_roster=false 是舊批次（無名單，issued 視為全班，維持舊行為）；
    // 新批次建立時勾選學員（預設全班）寫入 hr_tc_batch_students，issued 只推進名單內未標「未過」的人。
    // 個人考證結果（通過／未過、證書編號）記在名單列上。
    await pool.query("ALTER TABLE hr_tc_batches ADD COLUMN IF NOT EXISTS has_roster BOOLEAN NOT NULL DEFAULT FALSE");
    // 批次實際發證日期（第二輪第 14 項）：個人紀錄 issued_date 填這個實際日期，
    // 不再拿班別預計取證日冒充；舊批次為 NULL，轉已發證時由 API 填當天或中心填的日期。
    await pool.query('ALTER TABLE hr_tc_batches ADD COLUMN IF NOT EXISTS issued_date DATE');
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_batch_students (
      batch_id BIGINT NOT NULL REFERENCES hr_tc_batches(id) ON DELETE CASCADE,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      result TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','passed','failed')),
      certificate_no TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(batch_id, worker_id)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_batch_students_worker ON hr_tc_batch_students(worker_id)');
    // 結訓證據未達標的確認放行紀錄（第 7 項）：證據只警告不擋結訓，中心確認放行時留紀錄（誰、何時、備註）。
    // 個人取證紀錄＝取證單一事實來源（第 14 項）：批次名單與 CAV 文件是證據來源，
    // 同步進這張表並標 source；訓練狀態 certified、案件必備證照、班別取證日改由它推導。
    // 更正過的紀錄（corrected_at）不被證據同步覆寫，狀態可退（revoked／failed）。
    // 批次／班別刪除時紀錄保留（SET NULL），個人取證事實不跟著證據容器消失。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_certification_records (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      center_id BIGINT REFERENCES hr_members(id) ON DELETE SET NULL,
      class_id BIGINT REFERENCES hr_tc_classes(id) ON DELETE SET NULL,
      batch_id BIGINT REFERENCES hr_tc_batches(id) ON DELETE SET NULL,
      certification_name TEXT NOT NULL DEFAULT '',
      case_certification_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','assessment','obtained','failed','revoked')),
      certificate_no TEXT NOT NULL DEFAULT '',
      issued_date DATE,
      source TEXT NOT NULL DEFAULT 'manual',
      source_key TEXT NOT NULL UNIQUE,
      corrected_by TEXT NOT NULL DEFAULT '',
      correction_note TEXT NOT NULL DEFAULT '',
      corrected_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_certification_records_worker ON hr_tc_certification_records(worker_id, status)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_certification_records_class ON hr_tc_certification_records(class_id, status)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_certification_records_center ON hr_tc_certification_records(center_id)');
    // 舊資料 backfill 五來源：水位守衛只跑一次。部署後第一次啟動再跑最後一次，
    // 確認存量紀錄補齊後寫水位；之後啟動跳過，更正撤銷的紀錄不會被 backfill 復活。
    // 新證據由批次／CAV／手動同步即時寫入個人紀錄，不靠 backfill。
    try {
    if (!await migrationWatermarkDone(pool.query.bind(pool), CERT_BACKFILL_WATERMARK.key, CERT_BACKFILL_WATERMARK.version)) {
      // 1) 批次名單列 → 個人紀錄（未過優先、已發證＝已取得、送件＝考照中）。
      const caseNameSql = `CASE
        WHEN cert.name ~* 'caregiving|caregiver' OR cert.name LIKE '%看護%' OR cert.name LIKE '%照顧服務%' THEN 'Caregiving NC2'
        WHEN cert.name ~* 'nc[[:space:]]*(2|ii)|nc2|cav'
          AND cert.name !~* 'cookery|welding|housekeeping|bread|pastry|electrical|plumbing|carpentry|masonry|barista|tourism|computer|electronics|automotive|smaw'
          AND cert.name NOT LIKE '%烹飪%' AND cert.name NOT LIKE '%焊接%' AND cert.name NOT LIKE '%家政%'
          THEN 'Caregiving NC2' ELSE '' END`;
      await pool.query(`INSERT INTO hr_tc_certification_records
          (worker_id, center_id, class_id, batch_id, certification_name, case_certification_name,
           status, certificate_no, issued_date, source, source_key)
        SELECT bs.worker_id, cl.center_id, cl.id, b.id, cert.name, ${caseNameSql},
          CASE WHEN bs.result='failed' THEN 'failed' WHEN b.status='issued' THEN 'obtained'
               WHEN b.status='submitted' THEN 'assessment' ELSE 'pending' END,
          bs.certificate_no,
          CASE WHEN b.status='issued' AND bs.result<>'failed' THEN cl.certificate_issue_date END,
          'backfill_batch', 'batch:' || b.id || ':worker:' || bs.worker_id
        FROM hr_tc_batch_students bs JOIN hr_tc_batches b ON b.id=bs.batch_id
        JOIN hr_tc_classes cl ON cl.id=b.class_id JOIN hr_tc_certifications cert ON cert.id=cl.certification_id
        ON CONFLICT (source_key) DO NOTHING`);
      // 2) 舊批次無名單且已送件／已發證：全班報名者各一筆（維持舊的「全班一起」語意，但落到個人紀錄）。
      await pool.query(`INSERT INTO hr_tc_certification_records
          (worker_id, center_id, class_id, batch_id, certification_name, case_certification_name,
           status, issued_date, source, source_key)
        SELECT e.worker_id, cl.center_id, cl.id, b.id, cert.name, ${caseNameSql},
          CASE WHEN b.status='issued' THEN 'obtained' ELSE 'assessment' END,
          CASE WHEN b.status='issued' THEN cl.certificate_issue_date END,
          'backfill_batch', 'batch:' || b.id || ':worker:' || e.worker_id
        FROM hr_tc_batches b JOIN hr_tc_classes cl ON cl.id=b.class_id
        JOIN hr_tc_certifications cert ON cert.id=cl.certification_id
        JOIN hr_tc_enrollments e ON e.class_id=cl.id
        WHERE NOT b.has_roster AND b.status IN ('submitted','issued')
        ON CONFLICT (source_key) DO NOTHING`);
      // 3) CAV 文件已核准、4) 訓練狀態手動 certified、5) 案件必備證照已取得：
      // 這些表可能還沒建（單獨呼叫本 schema 時），先確認存在再 backfill，不擋既有流程。
      const [{ docs, health, cases }] = (await pool.query(`SELECT
        to_regclass('hr_worker_documents') IS NOT NULL AS docs,
        to_regclass('hr_worker_health_training') IS NOT NULL AS health,
        to_regclass('hr_case_certifications') IS NOT NULL AND to_regclass('hr_cases') IS NOT NULL AS cases`)).rows;
      if (docs) await pool.query(`INSERT INTO hr_tc_certification_records
          (worker_id, certification_name, case_certification_name, status, source, source_key)
        SELECT worker_id, 'Caregiving NC2', 'Caregiving NC2', 'obtained', 'backfill_cav', 'cav:worker:' || worker_id
        FROM hr_worker_documents WHERE name='CAV／NC2 TESDA' AND applicable AND status='approved'
        ON CONFLICT (source_key) DO NOTHING`);
      if (cases) await pool.query(`INSERT INTO hr_tc_certification_records
          (worker_id, certification_name, case_certification_name, status, source, source_key)
        SELECT DISTINCT ON (c.worker_id, k.name) c.worker_id, k.name, k.name, 'obtained', 'backfill_case',
          'case_certification:worker:' || c.worker_id || ':' || k.name
        FROM hr_case_certifications k JOIN hr_cases c ON c.id=k.case_id
        WHERE k.status='obtained'
          AND NOT EXISTS (SELECT 1 FROM hr_tc_certification_records r
            WHERE r.worker_id=c.worker_id AND r.case_certification_name=k.name AND r.status='obtained')
        ORDER BY c.worker_id, k.name, k.updated_at DESC
        ON CONFLICT (source_key) DO NOTHING`);
      // 手動 certified 不知道是哪張證照：名稱留空，只支撐訓練狀態推導，不投影案件必備證照。
      if (health) await pool.query(`INSERT INTO hr_tc_certification_records
          (worker_id, certification_name, case_certification_name, status, source, source_key)
        SELECT h.worker_id, '', '', 'obtained', 'backfill_manual',
          'manual:worker:' || h.worker_id || ':training-status'
        FROM hr_worker_health_training h WHERE h.training_status='certified'
          AND NOT EXISTS (SELECT 1 FROM hr_tc_certification_records r
            WHERE r.worker_id=h.worker_id AND r.status='obtained')
        ON CONFLICT (source_key) DO NOTHING`);
      await markMigrationWatermark(pool.query.bind(pool), CERT_BACKFILL_WATERMARK.key, CERT_BACKFILL_WATERMARK.version);
    }
    } catch (error) { console.error('hr_tc_cert_backfill_failed', error?.code || error?.name || 'Error', error?.message || ''); }
    // 案件證照收斂為唯讀投影（第二輪第 14 項，一次性水位）：
    // 1) 存量案件證照（非未開始）若完全沒有對應個人紀錄，補一筆 backfill_case
    //    （source_key 與案件頁手動入口相同，之後入口直接更新同一筆，不再雙寫）；
    //    已有個人紀錄（含更正撤銷）者不補，避免把撤銷復活。
    // 2) 未結案案件的必備證照狀態依個人紀錄重投影一次，清掉舊雙寫留下的不一致；
    //    完全沒有個人紀錄的舊案件維持舊值（fallback）。
    try {
    if (!await migrationWatermarkDone(pool.query.bind(pool), CASE_CERT_PROJECTION_WATERMARK.key, CASE_CERT_PROJECTION_WATERMARK.version)) {
      const [{ cases }] = (await pool.query(`SELECT
        to_regclass('hr_case_certifications') IS NOT NULL AND to_regclass('hr_cases') IS NOT NULL AS cases`)).rows;
      if (cases) {
        await pool.query(`INSERT INTO hr_tc_certification_records
            (worker_id, certification_name, case_certification_name, status, source, source_key)
          SELECT DISTINCT ON (c.worker_id, k.name) c.worker_id, k.name, k.name,
            CASE k.status WHEN 'obtained' THEN 'obtained' WHEN 'assessment' THEN 'assessment' ELSE 'pending' END,
            'backfill_case', 'case_certification:worker:' || c.worker_id || ':' || k.name
          FROM hr_case_certifications k JOIN hr_cases c ON c.id=k.case_id
          WHERE k.status <> 'not_started'
            AND NOT EXISTS (SELECT 1 FROM hr_tc_certification_records r
              WHERE r.worker_id=c.worker_id AND r.case_certification_name=k.name)
          ORDER BY c.worker_id, k.name, k.updated_at DESC
          ON CONFLICT (source_key) DO NOTHING`);
        await pool.query(`UPDATE hr_case_certifications k
          SET status = d.projected, updated_by = 'system:cert-record', updated_at = NOW()
          FROM hr_cases c
          JOIN (
            SELECT worker_id, case_certification_name,
              CASE WHEN bool_or(status='obtained') THEN 'obtained'
                   WHEN bool_or(status IN ('assessment','failed')) THEN 'assessment'
                   ELSE 'training' END AS projected
            FROM hr_tc_certification_records
            WHERE case_certification_name <> ''
            GROUP BY worker_id, case_certification_name
          ) d ON d.worker_id=c.worker_id
          WHERE c.id=k.case_id AND d.case_certification_name=k.name AND c.status <> 'closed' AND k.status <> d.projected`);
      }
      await markMigrationWatermark(pool.query.bind(pool), CASE_CERT_PROJECTION_WATERMARK.key, CASE_CERT_PROJECTION_WATERMARK.version);
    }
    } catch (error) { console.error('hr_tc_case_cert_projection_failed', error?.code || error?.name || 'Error', error?.message || ''); }
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_completion_overrides (
      enrollment_id BIGINT PRIMARY KEY REFERENCES hr_tc_enrollments(id) ON DELETE CASCADE,
      note TEXT NOT NULL DEFAULT '',
      confirmed_by TEXT NOT NULL DEFAULT '',
      confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    // 放行證據快照（第二輪第 11 項）：放行當下的證據數字（單元／測驗／出席率、點名天數、
    // 未達標原因）存下來，事後可稽核「放行了什麼」；舊紀錄為 NULL（放行時還沒有快照）。
    await pool.query('ALTER TABLE hr_tc_completion_overrides ADD COLUMN IF NOT EXISTS evidence_snapshot JSONB');
    // 延誤／撤銷通知仲介的防重複節流紀錄（第二輪第 12 項）：(kind, ref) 一列，
    // 同一事件只通知一次、高風險類以 last_sent_at 冷卻（見 hr-member-notices）。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_agency_alert_log (
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(kind, ref)
    )`);
    // 出席記錄（第 16 項）：老師／中心人員逐日點名，一位學員在一個班別一天一列。
    // 以 class_id＋worker_id 記錄（不綁 enrollment，取消報名後出席紀錄仍保留供查核）；
    // recorded_by_member_id 是點名者會員（管理者代入時為管理者會員或 NULL），recorded_by 存顯示名稱留痕。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_attendance (
      id BIGSERIAL PRIMARY KEY,
      class_id BIGINT NOT NULL REFERENCES hr_tc_classes(id) ON DELETE CASCADE,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      session_date DATE NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present','absent','late','leave')),
      recorded_by_member_id BIGINT,
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(class_id, worker_id, session_date)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_attendance_class_date ON hr_tc_attendance(class_id, session_date)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_attendance_worker ON hr_tc_attendance(worker_id)');
    // 點名去中心化（第二輪第 15 項）：學員自簽（source='self'、confirm_status='pending'，
    // 中心確認後才計入出席率／證據；駁回保留紀錄不計）。舊紀錄預設 center／confirmed，
    // 口徑不變。teacher 為未來老師登入角色預留值域（本輪不新增角色）。
    // 班別 class_days＝上課日星期串（'1,2,3,4,5'），空＝未設定（期間內任一天可自簽）。
    await pool.query("ALTER TABLE hr_tc_attendance ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'center'");
    await pool.query("ALTER TABLE hr_tc_attendance ADD COLUMN IF NOT EXISTS confirm_status TEXT NOT NULL DEFAULT 'confirmed'");
    await pool.query("ALTER TABLE hr_tc_attendance ADD COLUMN IF NOT EXISTS confirmed_by TEXT NOT NULL DEFAULT ''");
    await pool.query('ALTER TABLE hr_tc_attendance ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ');
    await pool.query(`DO $$ BEGIN
      ALTER TABLE hr_tc_attendance ADD CONSTRAINT hr_tc_attendance_source_check
        CHECK (source IN ('self','center','teacher'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await pool.query(`DO $$ BEGIN
      ALTER TABLE hr_tc_attendance ADD CONSTRAINT hr_tc_attendance_confirm_status_check
        CHECK (confirm_status IN ('pending','confirmed','rejected'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_attendance_pending ON hr_tc_attendance(class_id, session_date) WHERE confirm_status = \'pending\'');
    await pool.query("ALTER TABLE hr_tc_classes ADD COLUMN IF NOT EXISTS class_days TEXT NOT NULL DEFAULT ''");
    // 結業證書（第 16 項）：一筆報名一張證書（UNIQUE enrollment_id，重複發證回傳既有、不換號）；
    // certificate_no 是中心自己的結業證書編號（UNIQUE(center_id, certificate_no) 防重複），
    // batch_certificate_no 快照批次個人證書編號（hr_tc_batch_students.certificate_no，有才填），兩號並列銜接。
    // 姓名／課程／班別日期／中心名稱發證時快照，之後改名不影響已發證書內容。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_completion_certificates (
      id BIGSERIAL PRIMARY KEY,
      enrollment_id BIGINT NOT NULL UNIQUE REFERENCES hr_tc_enrollments(id) ON DELETE CASCADE,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      class_id BIGINT NOT NULL REFERENCES hr_tc_classes(id) ON DELETE CASCADE,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      certificate_no TEXT NOT NULL,
      batch_certificate_no TEXT NOT NULL DEFAULT '',
      student_name TEXT NOT NULL,
      course_name TEXT NOT NULL DEFAULT '',
      certification_name TEXT NOT NULL DEFAULT '',
      class_name TEXT NOT NULL DEFAULT '',
      center_name TEXT NOT NULL DEFAULT '',
      training_start_date DATE,
      training_end_date DATE,
      issued_by TEXT NOT NULL DEFAULT '',
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(center_id, certificate_no)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_completion_certificates_worker ON hr_tc_completion_certificates(worker_id)');
    // 第二輪第 7 項：催促紀錄加來源（manual／auto）、階段與實際送達人數——
    // 沒送達不算催過，效果標記（催後已學習／仍無活動／需真人）以送達為準；
    // kind 加 consent（催簽同意書）與 documents（催補文件），今天頁一鍵動作共用同一套冷卻。
    await pool.query("ALTER TABLE hr_tc_nudges ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'");
    await pool.query("ALTER TABLE hr_tc_nudges ADD COLUMN IF NOT EXISTS phase TEXT NOT NULL DEFAULT ''");
    await pool.query('ALTER TABLE hr_tc_nudges ADD COLUMN IF NOT EXISTS delivered_count INTEGER');
    await pool.query(`DO $$ BEGIN
      ALTER TABLE hr_tc_nudges DROP CONSTRAINT IF EXISTS hr_tc_nudges_kind_check;
      ALTER TABLE hr_tc_nudges ADD CONSTRAINT hr_tc_nudges_kind_check
        CHECK (kind IN ('lagging','tuition','consent','documents'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    // 第二輪第 9 項：部分繳費（partial，只開唯讀預覽）與學員「我已繳費」回報欄位。
    // 回報不開通：中心核准才記收費並清回報；退回只清回報。
    await pool.query(`DO $$ BEGIN
      ALTER TABLE hr_tc_enrollments DROP CONSTRAINT IF EXISTS hr_tc_enrollments_payment_status_check;
      ALTER TABLE hr_tc_enrollments ADD CONSTRAINT hr_tc_enrollments_payment_status_check
        CHECK (payment_status IN ('unpaid','partial','paid'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await pool.query('ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_reported_at TIMESTAMPTZ');
    await pool.query('ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_reported_amount NUMERIC(12,2)');
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_reported_method TEXT NOT NULL DEFAULT ''");
    await pool.query("ALTER TABLE hr_tc_enrollments ADD COLUMN IF NOT EXISTS payment_reported_note TEXT NOT NULL DEFAULT ''");
    // 舊學員報名／候補意願表（第二輪第 9 項）：意願入口已移除，資料表與舊紀錄保留不刪。
    // 同一學員同一班別同時只能有一筆待處理意願（partial unique index）。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_enrollment_requests (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      center_id BIGINT NOT NULL REFERENCES hr_members(id) ON DELETE CASCADE,
      class_id BIGINT NOT NULL REFERENCES hr_tc_classes(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'enroll' CHECK (kind IN ('enroll','waitlist')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
      note TEXT NOT NULL DEFAULT '',
      decided_by TEXT NOT NULL DEFAULT '',
      decided_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS hr_tc_enrollment_requests_pending
      ON hr_tc_enrollment_requests(worker_id, class_id) WHERE status='pending'`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_enrollment_requests_center ON hr_tc_enrollment_requests(center_id, status, created_at)');
  });
}

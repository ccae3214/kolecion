import pool from '@/lib/db';
import { ensureHrIdentitySchema } from '@/lib/hr-access';
import { migrateOnce } from './migrate-once.js';

// 訓練中心工作區：老師與證照、課程、開班（訓練／考證／取證日期）、證照批次。
// 訓練中心本身是 hr_members 裡 role='training_center' 的會員，所有資料以 center_id 區分。

export function ensureTrainingCenterSchema() {
  return migrateOnce('training-center', async () => {
    await ensureHrIdentitySchema();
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
    // 工人的學習進度：讀完（標記）的單元；單元或工人刪除時一併刪除。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_unit_progress (
      id BIGSERIAL PRIMARY KEY,
      worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
      unit_id BIGINT NOT NULL REFERENCES hr_tc_course_units(id) ON DELETE CASCADE,
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(worker_id, unit_id)
    )`);
    // 單元小測驗成績：工人每送出一次測驗就記一筆（可重複作答），訓練中心用來查看學員的測驗成績。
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
    // 華語家教字卡進度＋間隔複習排程（每位工人每張卡一列，card_id 是字卡資料的 id）。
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
    // 工人報名班別：工人頁面的訓練課程與日期提醒由此關聯產生。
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
    // 催促紀錄：訓練中心一鍵推播提醒落後學員（lagging）或催繳學費（tuition）時記一筆，
    // 畫面顯示已催次數與上次催促時間；報名取消時一併刪除。
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_nudges (
      id BIGSERIAL PRIMARY KEY,
      enrollment_id BIGINT NOT NULL REFERENCES hr_tc_enrollments(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('lagging','tuition')),
      actor_member_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_nudges_enrollment ON hr_tc_nudges(enrollment_id, kind, created_at DESC)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_classes_center ON hr_tc_classes(center_id, training_start_date)');
    // 批次綁學員名單（第 8 項）：has_roster=false 是舊批次（無名單，issued 視為全班，維持舊行為）；
    // 新批次建立時勾選學員（預設全班）寫入 hr_tc_batch_students，issued 只推進名單內未標「未過」的人。
    // 個人考證結果（通過／未過、證書編號）記在名單列上。
    await pool.query("ALTER TABLE hr_tc_batches ADD COLUMN IF NOT EXISTS has_roster BOOLEAN NOT NULL DEFAULT FALSE");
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
    await pool.query(`CREATE TABLE IF NOT EXISTS hr_tc_completion_overrides (
      enrollment_id BIGINT PRIMARY KEY REFERENCES hr_tc_enrollments(id) ON DELETE CASCADE,
      note TEXT NOT NULL DEFAULT '',
      confirmed_by TEXT NOT NULL DEFAULT '',
      confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
      note TEXT NOT NULL DEFAULT '',
      recorded_by_member_id BIGINT,
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(class_id, worker_id, session_date)
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_attendance_class_date ON hr_tc_attendance(class_id, session_date)');
    await pool.query('CREATE INDEX IF NOT EXISTS hr_tc_attendance_worker ON hr_tc_attendance(worker_id)');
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
  });
}

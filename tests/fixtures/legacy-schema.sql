-- 舊版 schema fixture（系統盲點 11）：只保留早期核心表與舊欄位，
-- 用來驗證 startup migrations 能把舊資料庫升級到現行 schema 且不遺失資料。
-- 刻意缺少：hr_workers.resume_profile/taiwan_sim_number/agency_id、
-- hr_employers.employer_profile/agency_id、hr_cases.assigned_member_id/closed_at/
-- medical_status/training_status、步驟表的 detail/source/corrected_at，
-- 以及 hr_agencies/hr_members 等後來才新增的表。
-- 文件仍是舊的案件層 hr_case_requirements（含已核准 TDOS 與舊名稱護照）。

CREATE TABLE hr_employers (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_workers (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  nationality TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  job_preference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_cases (
  id BIGSERIAL PRIMARY KEY,
  case_number TEXT NOT NULL UNIQUE,
  employer_id BIGINT NOT NULL REFERENCES hr_employers(id),
  worker_id BIGINT NOT NULL REFERENCES hr_workers(id),
  job_type TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'intake',
  status TEXT NOT NULL DEFAULT 'open',
  expected_start_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_application_steps (
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  label TEXT NOT NULL,
  started_on DATE,
  completed_on DATE,
  note TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(case_id, step_key)
);

CREATE TABLE hr_worker_progress_steps (
  worker_id BIGINT NOT NULL REFERENCES hr_workers(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  started_on DATE,
  completed_on DATE,
  note TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (worker_id, step_key)
);

CREATE TABLE hr_case_requirements (
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  required BOOLEAN NOT NULL DEFAULT TRUE,
  entry_gate BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'missing',
  review_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_document_submissions (
  id BIGSERIAL PRIMARY KEY,
  requirement_id BIGINT NOT NULL REFERENCES hr_case_requirements(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  filename TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(requirement_id, version_number)
);

INSERT INTO hr_employers(id, name) VALUES (1, 'Legacy Employer');
INSERT INTO hr_workers(id, name, nationality, job_preference) VALUES (1, 'Legacy Worker', 'Philippines', '家庭看護');
INSERT INTO hr_cases(id, case_number, employer_id, worker_id, stage, status)
  VALUES (1, 'LEGACY-001', 1, 1, 'documents', 'open');
INSERT INTO hr_application_steps(case_id, step_key, label, started_on, completed_on, note)
  VALUES (1, 'umid', 'UMID', '2025-01-02', '2025-01-03', 'legacy umid note');
INSERT INTO hr_worker_progress_steps(worker_id, step_key, started_on, completed_on, note)
  VALUES (1, 'umid', '2025-01-02', '2025-01-03', 'legacy umid note');
INSERT INTO hr_case_requirements(id, case_id, name, status, updated_at)
  VALUES (1, 1, 'TDOS（Post-Arrival Orientation Seminar — In Taiwan）', 'approved', '2025-02-01T00:00:00Z'),
         (2, 1, '護照資料頁', 'submitted', '2025-02-02T00:00:00Z');
INSERT INTO hr_document_submissions(requirement_id, version_number, filename, submitted_by)
  VALUES (2, 1, 'passport.pdf', 'legacy@example.com');

SELECT setval('hr_employers_id_seq', 1);
SELECT setval('hr_workers_id_seq', 1);
SELECT setval('hr_cases_id_seq', 1);
SELECT setval('hr_case_requirements_id_seq', 2);

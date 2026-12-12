CREATE TABLE schools (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  academic_year TEXT NOT NULL DEFAULT '2026–2027',
  director_name TEXT NOT NULL DEFAULT '',
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schools (id, name, short_name)
VALUES ('00000000-0000-4000-8000-000000000001', 'Maktab nomi', 'Maktab');

CREATE TABLE classes (
  id UUID PRIMARY KEY,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 1 AND 11),
  section TEXT NOT NULL CHECK (section IN ('A', 'B', 'V', 'G')),
  track TEXT NOT NULL CHECK (track IN ('EXACT', 'NATURAL')),
  academic_year TEXT NOT NULL DEFAULT '2026–2027',
  room TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (grade, section, academic_year),
  CHECK (
    (section IN ('A', 'B') AND track = 'EXACT') OR
    (section IN ('V', 'G') AND track = 'NATURAL')
  )
);

INSERT INTO classes (id, grade, section, track, room) VALUES
  ('10000000-0000-4000-8000-000000000001', 9, 'A', 'EXACT', '204'),
  ('10000000-0000-4000-8000-000000000002', 9, 'B', 'EXACT', '205'),
  ('10000000-0000-4000-8000-000000000003', 9, 'V', 'NATURAL', '301'),
  ('10000000-0000-4000-8000-000000000004', 9, 'G', 'NATURAL', '302');

CREATE TABLE subjects (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  short_name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2563eb',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO subjects (id, name, short_name, color) VALUES
  ('20000000-0000-4000-8000-000000000001', 'Matematika', 'MAT', '#2563eb'),
  ('20000000-0000-4000-8000-000000000002', 'Fizika', 'FIZ', '#7c3aed'),
  ('20000000-0000-4000-8000-000000000003', 'Informatika', 'INF', '#0891b2'),
  ('20000000-0000-4000-8000-000000000004', 'Biologiya', 'BIO', '#16a34a'),
  ('20000000-0000-4000-8000-000000000005', 'Kimyo', 'KIM', '#ea580c'),
  ('20000000-0000-4000-8000-000000000006', 'Ona tili', 'ONA', '#db2777'),
  ('20000000-0000-4000-8000-000000000007', 'Ingliz tili', 'ING', '#0f766e'),
  ('20000000-0000-4000-8000-000000000008', 'Tarix', 'TAR', '#a16207');

CREATE TABLE time_slots (
  id UUID PRIMARY KEY,
  period_number SMALLINT NOT NULL UNIQUE CHECK (period_number BETWEEN 1 AND 12),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  CHECK (end_time > start_time)
);

INSERT INTO time_slots (id, period_number, start_time, end_time) VALUES
  ('30000000-0000-4000-8000-000000000001', 1, '08:30', '09:15'),
  ('30000000-0000-4000-8000-000000000002', 2, '09:25', '10:10'),
  ('30000000-0000-4000-8000-000000000003', 3, '10:30', '11:15'),
  ('30000000-0000-4000-8000-000000000004', 4, '11:25', '12:10'),
  ('30000000-0000-4000-8000-000000000005', 5, '12:20', '13:05'),
  ('30000000-0000-4000-8000-000000000006', 6, '13:15', '14:00'),
  ('30000000-0000-4000-8000-000000000007', 7, '14:10', '14:55'),
  ('30000000-0000-4000-8000-000000000008', 8, '15:05', '15:50');

CREATE TABLE users (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'STAFF', 'TEACHER', 'STUDENT')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  password_hash TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  class_id UUID REFERENCES classes(id) ON DELETE RESTRICT,
  student_code TEXT UNIQUE,
  position TEXT,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  middle_name TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  pinfl TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'O''zbekiston',
  region TEXT NOT NULL DEFAULT 'Toshkent shahri',
  district TEXT NOT NULL DEFAULT 'Yunusobod tumani',
  address TEXT NOT NULL DEFAULT 'IntilSchool o''quv binosi',
  institution_name TEXT NOT NULL DEFAULT 'INTILSCHOOL ixtisoslashtirilgan maktabi',
  bio TEXT NOT NULL DEFAULT '',
  future_goal TEXT NOT NULL DEFAULT '',
  public_profile_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (role <> 'STUDENT' OR (class_id IS NOT NULL AND student_code IS NOT NULL)),
  CHECK (role <> 'STAFF' OR position IS NOT NULL)
);

ALTER TABLE schools
  ADD CONSTRAINT schools_updated_by_fkey
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE teacher_subjects (
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, subject_id)
);

CREATE TABLE timetable_entries (
  id UUID PRIMARY KEY,
  class_id UUID NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 6),
  time_slot_id UUID NOT NULL REFERENCES time_slots(id) ON DELETE RESTRICT,
  room TEXT NOT NULL DEFAULT '',
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, weekday, time_slot_id),
  UNIQUE (teacher_id, weekday, time_slot_id)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_hash TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idle_expires_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE login_attempts (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('SUCCESS', 'FAILURE')),
  ip_address TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE backups (
  id UUID PRIMARY KEY,
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('REQUESTED', 'COMPLETED', 'FAILED', 'NEEDS_CONFIGURATION')),
  provider_reference TEXT,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE xp_rules (
  id UUID PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('CERTIFICATE', 'OLYMPIAD', 'CHARACTER', 'ZAKOVAT', 'TEACHER_CHOICE')),
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  xp SMALLINT NOT NULL CHECK (xp >= 0),
  priority SMALLINT NOT NULL DEFAULT 1,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO xp_rules (id, category, code, label, xp, priority, metadata) VALUES
  ('40000000-0000-4000-8000-000000000001', 'CERTIFICATE', 'CEFR_B1', 'CEFR B1', 30, 2, '{}'),
  ('40000000-0000-4000-8000-000000000002', 'CERTIFICATE', 'CEFR_B2', 'CEFR B2', 45, 2, '{}'),
  ('40000000-0000-4000-8000-000000000003', 'CERTIFICATE', 'CEFR_C1', 'CEFR C1', 65, 2, '{}'),
  ('40000000-0000-4000-8000-000000000004', 'CERTIFICATE', 'IELTS_6', 'IELTS 6.0–6.5', 40, 2, '{}'),
  ('40000000-0000-4000-8000-000000000005', 'CERTIFICATE', 'IELTS_7', 'IELTS 7.0–7.5', 60, 2, '{}'),
  ('40000000-0000-4000-8000-000000000006', 'CERTIFICATE', 'IELTS_8', 'IELTS 8.0+', 80, 2, '{}'),
  ('40000000-0000-4000-8000-000000000007', 'OLYMPIAD', 'SCHOOL_1', 'Maktab bosqichi — 1-o‘rin', 30, 3, '{"stage":"SCHOOL","rank":1}'),
  ('40000000-0000-4000-8000-000000000008', 'OLYMPIAD', 'SCHOOL_2', 'Maktab bosqichi — 2-o‘rin', 25, 3, '{"stage":"SCHOOL","rank":2}'),
  ('40000000-0000-4000-8000-000000000009', 'OLYMPIAD', 'SCHOOL_3', 'Maktab bosqichi — 3-o‘rin', 20, 3, '{"stage":"SCHOOL","rank":3}'),
  ('40000000-0000-4000-8000-000000000010', 'OLYMPIAD', 'DISTRICT_1', 'Tuman bosqichi — 1-o‘rin', 60, 3, '{"stage":"DISTRICT","rank":1}'),
  ('40000000-0000-4000-8000-000000000011', 'OLYMPIAD', 'DISTRICT_2', 'Tuman bosqichi — 2-o‘rin', 50, 3, '{"stage":"DISTRICT","rank":2}'),
  ('40000000-0000-4000-8000-000000000012', 'OLYMPIAD', 'DISTRICT_3', 'Tuman bosqichi — 3-o‘rin', 40, 3, '{"stage":"DISTRICT","rank":3}'),
  ('40000000-0000-4000-8000-000000000013', 'OLYMPIAD', 'REGION_1', 'Viloyat bosqichi — 1-o‘rin', 120, 3, '{"stage":"REGION","rank":1}'),
  ('40000000-0000-4000-8000-000000000014', 'OLYMPIAD', 'REGION_2', 'Viloyat bosqichi — 2-o‘rin', 105, 3, '{"stage":"REGION","rank":2}'),
  ('40000000-0000-4000-8000-000000000015', 'OLYMPIAD', 'REGION_3', 'Viloyat bosqichi — 3-o‘rin', 90, 3, '{"stage":"REGION","rank":3}'),
  ('40000000-0000-4000-8000-000000000016', 'OLYMPIAD', 'NATIONAL_1', 'Respublika bosqichi — 1-o‘rin', 180, 3, '{"stage":"NATIONAL","rank":1}'),
  ('40000000-0000-4000-8000-000000000017', 'OLYMPIAD', 'NATIONAL_2', 'Respublika bosqichi — 2-o‘rin', 165, 3, '{"stage":"NATIONAL","rank":2}'),
  ('40000000-0000-4000-8000-000000000018', 'OLYMPIAD', 'NATIONAL_3', 'Respublika bosqichi — 3-o‘rin', 150, 3, '{"stage":"NATIONAL","rank":3}'),
  ('40000000-0000-4000-8000-000000000019', 'CHARACTER', 'CHARACTER_TOP3', 'Character TOP 3', 50, 1, '{}'),
  ('40000000-0000-4000-8000-000000000020', 'ZAKOVAT', 'ZAKOVAT_1', 'Zakovat — 1-o‘rin', 50, 1, '{"rank":1}'),
  ('40000000-0000-4000-8000-000000000021', 'ZAKOVAT', 'ZAKOVAT_2', 'Zakovat — 2-o‘rin', 40, 1, '{"rank":2}'),
  ('40000000-0000-4000-8000-000000000022', 'ZAKOVAT', 'ZAKOVAT_3', 'Zakovat — 3-o‘rin', 30, 1, '{"rank":3}'),
  ('40000000-0000-4000-8000-000000000023', 'TEACHER_CHOICE', 'TEACHER_CHOICE', 'Teacher’s Choice', 10, 1, '{}'),
  ('40000000-0000-4000-8000-000000000024', 'CERTIFICATE', 'NATIONAL_C', 'Milliy sertifikat — C', 20, 2, '{}'),
  ('40000000-0000-4000-8000-000000000025', 'CERTIFICATE', 'NATIONAL_B', 'Milliy sertifikat — B', 45, 2, '{}'),
  ('40000000-0000-4000-8000-000000000026', 'CERTIFICATE', 'NATIONAL_A', 'Milliy sertifikat — A/A+', 70, 2, '{}');

CREATE TABLE student_achievements (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rule_id UUID NOT NULL REFERENCES xp_rules(id) ON DELETE RESTRICT,
  subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  month_key TEXT NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  achievement_date DATE NOT NULL,
  xp SMALLINT NOT NULL CHECK (xp >= 0),
  status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  awarded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  evidence_reference TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE teacher_choices (
  id UUID PRIMARY KEY,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  month_key TEXT NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  achievement_id UUID NOT NULL UNIQUE REFERENCES student_achievements(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (teacher_id, student_id, month_key)
);

CREATE TABLE attendance_summaries (
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  present_days SMALLINT NOT NULL DEFAULT 0 CHECK (present_days >= 0),
  unexcused_absences SMALLINT NOT NULL DEFAULT 0 CHECK (unexcused_absences >= 0),
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, month_key)
);

CREATE TABLE library_summaries (
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  books_read SMALLINT NOT NULL DEFAULT 0 CHECK (books_read >= 0),
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, month_key)
);

CREATE TABLE subject_months (
  id UUID PRIMARY KEY,
  month_key TEXT NOT NULL UNIQUE CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  winner_student_id UUID REFERENCES users(id) ON DELETE SET NULL,
  nomination_name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  chosen_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE podcast_episodes (
  id UUID PRIMARY KEY,
  month_key TEXT NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  guest_name TEXT NOT NULL DEFAULT '',
  duration_minutes SMALLINT,
  status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'RECORDED', 'PUBLISHED')),
  published_url TEXT,
  cover_image TEXT,
  recorded_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_role_status ON users (role, status);
CREATE INDEX idx_users_class_id ON users (class_id) WHERE class_id IS NOT NULL;
CREATE INDEX idx_timetable_class_day ON timetable_entries (class_id, weekday);
CREATE INDEX idx_timetable_teacher_day ON timetable_entries (teacher_id, weekday);
CREATE INDEX idx_sessions_user_id ON sessions (user_id);
CREATE INDEX idx_sessions_expiry ON sessions (expires_at);
CREATE INDEX idx_login_attempts_lookup ON login_attempts (username, ip_address, attempted_at DESC);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX idx_backups_created_at ON backups (created_at DESC);
CREATE INDEX idx_achievements_month_status ON student_achievements (month_key, status, student_id);
CREATE INDEX idx_achievements_student_date ON student_achievements (student_id, achievement_date DESC);
CREATE INDEX idx_teacher_choices_month_class ON teacher_choices (month_key, class_id, teacher_id);

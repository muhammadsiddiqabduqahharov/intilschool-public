-- Bring per-school schemas and fresh school installations to full parity with the
-- primary schema (club target classes, bell groups, conduct rules/columns,
-- homeroom/school profile fields, multi-subject teacher choices, and indexes).

CREATE TABLE IF NOT EXISTS bell_groups (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) >= 1 AND char_length(name) <= 80),
  grades smallint[] NOT NULL,
  periods jsonb NOT NULL,
  big_break_after smallint CHECK (big_break_after >= 1 AND big_break_after <= 8),
  sort_order smallint NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE club_schedule_entries
  ADD COLUMN IF NOT EXISTS target_classes text NOT NULL DEFAULT '';
ALTER TABLE club_schedule_entries DROP CONSTRAINT IF EXISTS club_schedule_entries_target_classes_check;
ALTER TABLE club_schedule_entries
  ADD CONSTRAINT club_schedule_entries_target_classes_check CHECK (char_length(target_classes) <= 120);

ALTER TABLE conduct_nominations
  ADD COLUMN IF NOT EXISTS achievement_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'conduct_nominations'::regclass
      AND conname = 'conduct_nominations_achievement_fk'
  ) THEN
    ALTER TABLE conduct_nominations
      ADD CONSTRAINT conduct_nominations_achievement_fk
      FOREIGN KEY (achievement_id) REFERENCES student_achievements(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS homeroom_lesson_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS homeroom_lesson_weekday smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS homeroom_lesson_period smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS homeroom_subject_id uuid,
  ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS district text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS telegram text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS director_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS first_academic_year smallint;

ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_homeroom_lesson_weekday_check;
ALTER TABLE schools ADD CONSTRAINT schools_homeroom_lesson_weekday_check CHECK (homeroom_lesson_weekday >= 1 AND homeroom_lesson_weekday <= 6);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_homeroom_lesson_period_check;
ALTER TABLE schools ADD CONSTRAINT schools_homeroom_lesson_period_check CHECK (homeroom_lesson_period >= 1 AND homeroom_lesson_period <= 9);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_region_check;
ALTER TABLE schools ADD CONSTRAINT schools_region_check CHECK (char_length(region) <= 80);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_district_check;
ALTER TABLE schools ADD CONSTRAINT schools_district_check CHECK (char_length(district) <= 80);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_website_check;
ALTER TABLE schools ADD CONSTRAINT schools_website_check CHECK (char_length(website) <= 160);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_telegram_check;
ALTER TABLE schools ADD CONSTRAINT schools_telegram_check CHECK (char_length(telegram) <= 80);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_tax_id_check;
ALTER TABLE schools ADD CONSTRAINT schools_tax_id_check CHECK (tax_id ~ '^([0-9]{9})?$');
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_director_phone_check;
ALTER TABLE schools ADD CONSTRAINT schools_director_phone_check CHECK (char_length(director_phone) <= 40);
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_first_academic_year_check;
ALTER TABLE schools ADD CONSTRAINT schools_first_academic_year_check CHECK (first_academic_year >= 2000 AND first_academic_year <= 2100);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schools'::regclass
      AND conname = 'schools_homeroom_subject_id_fkey'
  ) THEN
    ALTER TABLE schools
      ADD CONSTRAINT schools_homeroom_subject_id_fkey
      FOREIGN KEY (homeroom_subject_id) REFERENCES subjects(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS follows_bells boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS homeroom_lesson boolean NOT NULL DEFAULT false;

ALTER TABLE teacher_choices
  ADD COLUMN IF NOT EXISTS subject_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'teacher_choices'::regclass
      AND conname = 'teacher_choices_subject_id_fkey'
  ) THEN
    ALTER TABLE teacher_choices
      ADD CONSTRAINT teacher_choices_subject_id_fkey
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT;
  END IF;
END $$;
ALTER TABLE teacher_choices DROP CONSTRAINT IF EXISTS teacher_choices_teacher_id_student_id_month_key_key;
CREATE INDEX IF NOT EXISTS idx_teacher_choices_class_subject_month ON teacher_choices (class_id, subject_id, month_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_choices_unique ON teacher_choices (teacher_id, student_id, month_key, COALESCE(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE student_achievements DROP CONSTRAINT IF EXISTS student_achievements_source_check;
ALTER TABLE student_achievements
  ADD CONSTRAINT student_achievements_source_check
  CHECK (source IN ('LEGACY', 'ADMIN_REWARD', 'PRESET', 'REQUEST', 'TEACHER_CHOICE', 'TEACHER_FROM_STUDENT', 'CERTIFICATE', 'CONDUCT'));

ALTER TABLE xp_rules DROP CONSTRAINT IF EXISTS xp_rules_category_check;
ALTER TABLE xp_rules
  ADD CONSTRAINT xp_rules_category_check
  CHECK (category IN ('CERTIFICATE', 'OLYMPIAD', 'CHARACTER', 'ZAKOVAT', 'TEACHER_CHOICE', 'MANUAL', 'CONDUCT'));

INSERT INTO xp_rules (id, category, code, label, xp, priority, metadata, is_active) VALUES
  ('40000000-0000-4000-8000-000000000029', 'CONDUCT', 'CONDUCT_MONTH_CLASS_1', 'Oyning eng odobli o‘quvchisi (sinf) — 1-o‘rin', 10, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000030', 'CONDUCT', 'CONDUCT_MONTH_CLASS_2', 'Oyning eng odobli o‘quvchisi (sinf) — 2-o‘rin', 8, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000031', 'CONDUCT', 'CONDUCT_MONTH_CLASS_3', 'Oyning eng odobli o‘quvchisi (sinf) — 3-o‘rin', 6, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000032', 'CONDUCT', 'CONDUCT_MONTH_SCHOOL_1', 'Oyning eng odobli o‘quvchisi (maktab) — 1-o‘rin', 25, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000033', 'CONDUCT', 'CONDUCT_MONTH_SCHOOL_2', 'Oyning eng odobli o‘quvchisi (maktab) — 2-o‘rin', 20, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000034', 'CONDUCT', 'CONDUCT_MONTH_SCHOOL_3', 'Oyning eng odobli o‘quvchisi (maktab) — 3-o‘rin', 15, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000035', 'CONDUCT', 'CONDUCT_MONTH_SCHOOL_4', 'Oyning eng odobli o‘quvchisi (maktab) — 4-o‘rin', 12, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000036', 'CONDUCT', 'CONDUCT_MONTH_SCHOOL_5', 'Oyning eng odobli o‘quvchisi (maktab) — 5-o‘rin', 10, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000037', 'CONDUCT', 'CONDUCT_YEAR_CLASS_1', 'Yilning eng odobli o‘quvchisi (sinf) — 1-o‘rin', 30, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000038', 'CONDUCT', 'CONDUCT_YEAR_CLASS_2', 'Yilning eng odobli o‘quvchisi (sinf) — 2-o‘rin', 25, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000039', 'CONDUCT', 'CONDUCT_YEAR_CLASS_3', 'Yilning eng odobli o‘quvchisi (sinf) — 3-o‘rin', 20, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000040', 'CONDUCT', 'CONDUCT_YEAR_SCHOOL_1', 'Yilning eng odobli o‘quvchisi (maktab) — 1-o‘rin', 50, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000041', 'CONDUCT', 'CONDUCT_YEAR_SCHOOL_2', 'Yilning eng odobli o‘quvchisi (maktab) — 2-o‘rin', 45, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000042', 'CONDUCT', 'CONDUCT_YEAR_SCHOOL_3', 'Yilning eng odobli o‘quvchisi (maktab) — 3-o‘rin', 40, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000043', 'CONDUCT', 'CONDUCT_YEAR_SCHOOL_4', 'Yilning eng odobli o‘quvchisi (maktab) — 4-o‘rin', 35, 1, '{}', TRUE),
  ('40000000-0000-4000-8000-000000000044', 'CONDUCT', 'CONDUCT_YEAR_SCHOOL_5', 'Yilning eng odobli o‘quvchisi (maktab) — 5-o‘rin', 30, 1, '{}', TRUE)
ON CONFLICT (code) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_certificate_types_name ON certificate_types (lower(name));
CREATE INDEX IF NOT EXISTS idx_certificates_type ON certificates (type_id);
CREATE INDEX IF NOT EXISTS idx_lesson_attendance_student ON lesson_attendance (student_id);
CREATE INDEX IF NOT EXISTS idx_lesson_occurrences_class ON lesson_occurrences (class_id);
CREATE INDEX IF NOT EXISTS idx_substitutions_absent ON lesson_substitutions (absent_teacher_id);
CREATE INDEX IF NOT EXISTS idx_substitutions_teacher ON lesson_substitutions (teacher_id);
CREATE INDEX IF NOT EXISTS idx_skill_assessments_skill ON skill_assessments (skill_id);
CREATE INDEX IF NOT EXISTS idx_achievements_rule ON student_achievements (rule_id);
CREATE INDEX IF NOT EXISTS idx_teacher_subjects_subject ON teacher_subjects (subject_id);
CREATE INDEX IF NOT EXISTS idx_timetable_slot ON timetable_entries (time_slot_id);
CREATE INDEX IF NOT EXISTS idx_timetable_subject ON timetable_entries (subject_id);

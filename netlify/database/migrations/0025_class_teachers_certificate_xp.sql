-- Class teachers, certificate XP and a transparent XP ledger.
--  * every class may have one class teacher (sinf rahbari);
--  * certificates belong to a student or a teacher (holder_id) and grant XP
--    only when an authorised reviewer approves them, with the amount recorded;
--  * every XP row says where it came from, and a revocation keeps who, when and why.
-- Additive except for renaming certificates.student_id; apply to a restored copy first.

-- 1. Class teacher -----------------------------------------------------------
-- Deferrable: a restore inserts classes before users, and defers constraints for that.
ALTER TABLE classes ADD COLUMN IF NOT EXISTS homeroom_teacher_id UUID REFERENCES users(id) ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;
CREATE INDEX IF NOT EXISTS classes_homeroom_teacher ON classes (homeroom_teacher_id) WHERE homeroom_teacher_id IS NOT NULL;

-- 2. XP ledger ----------------------------------------------------------------
ALTER TABLE student_achievements DROP CONSTRAINT IF EXISTS student_achievements_status_check;
ALTER TABLE student_achievements ADD CONSTRAINT student_achievements_status_check
  CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED'));

ALTER TABLE student_achievements
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN IF NOT EXISTS certificate_id UUID,
  ADD COLUMN IF NOT EXISTS revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE student_achievements ADD CONSTRAINT student_achievements_source_check
  CHECK (source IN ('LEGACY', 'ADMIN_REWARD', 'PRESET', 'REQUEST', 'TEACHER_CHOICE', 'TEACHER_FROM_STUDENT', 'CERTIFICATE'));
ALTER TABLE student_achievements ADD CONSTRAINT student_achievements_revoke_reason_length
  CHECK (char_length(revoke_reason) <= 1000);
ALTER TABLE student_achievements ADD CONSTRAINT student_achievements_revoked_consistent
  CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL);

-- Name the source of rows written before this migration.
UPDATE student_achievements a SET source = CASE
    WHEN a.metadata->>'awardMode' = 'TEACHER_FROM_STUDENT' THEN 'TEACHER_FROM_STUDENT'
    WHEN a.metadata ? 'requestId' THEN 'REQUEST'
    WHEN EXISTS (SELECT 1 FROM teacher_choices tc WHERE tc.achievement_id = a.id) THEN 'TEACHER_CHOICE'
    WHEN a.metadata->>'awardMode' = 'MANUAL' THEN 'ADMIN_REWARD'
    WHEN a.metadata->>'awardMode' = 'PRESET' THEN 'PRESET'
    ELSE 'LEGACY'
  END
WHERE a.source = 'LEGACY';

-- Revocations used to be stored as REJECTED with the actor in metadata.
UPDATE student_achievements a SET
    status = 'REVOKED',
    revoked_by = (SELECT u.id FROM users u WHERE u.id::text = a.metadata->>'revokedBy'),
    revoked_at = COALESCE(NULLIF(a.metadata->>'revokedAt', '')::timestamptz, a.updated_at),
    revoke_reason = CASE WHEN a.metadata ? 'revokedWithSource'
      THEN 'Asosiy yutuq bilan birga bekor qilingan (tarixiy yozuv).'
      ELSE 'Sabab kiritilmagan (tarixiy yozuv).' END
WHERE a.status = 'REJECTED' AND a.metadata ? 'revokedBy';

CREATE INDEX IF NOT EXISTS student_achievements_certificate ON student_achievements (certificate_id) WHERE certificate_id IS NOT NULL;

-- A single system rule carries certificate XP; the amount lives on each row.
INSERT INTO xp_rules (id, category, code, label, xp, priority, metadata, is_active)
VALUES ('40000000-0000-4000-8000-000000000028', 'CERTIFICATE', 'CERTIFICATE_VERIFIED', 'Tasdiqlangan sertifikat', 0, 2,
  '{"customXp":true,"system":true}'::JSONB, TRUE)
ON CONFLICT (code) DO NOTHING;

-- 3. Certificates of students and teachers -------------------------------------
ALTER TABLE certificates RENAME COLUMN student_id TO holder_id;
ALTER INDEX IF EXISTS certificates_student RENAME TO certificates_holder;

ALTER TABLE certificates DROP CONSTRAINT IF EXISTS certificates_status_check;
ALTER TABLE certificates ADD CONSTRAINT certificates_status_check
  CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED', 'REVOKED'));

ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS xp_suggested SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS xp_awarded SMALLINT,
  ADD COLUMN IF NOT EXISTS xp_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS achievement_id UUID REFERENCES student_achievements(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE certificates ADD CONSTRAINT certificates_xp_range
  CHECK (xp_suggested BETWEEN 0 AND 1000 AND (xp_awarded IS NULL OR xp_awarded BETWEEN 0 AND 1000));
ALTER TABLE certificates ADD CONSTRAINT certificates_text_lengths
  CHECK (char_length(xp_note) <= 1000 AND char_length(revoke_reason) <= 1000);
ALTER TABLE certificates ADD CONSTRAINT certificates_revoked_consistent
  CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL);

-- Deferrable for the same reason: a restore inserts the ledger before certificates.
ALTER TABLE student_achievements ADD CONSTRAINT student_achievements_certificate_fk
  FOREIGN KEY (certificate_id) REFERENCES certificates(id) ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- A credential is live while pending or verified; rejected and revoked copies may be re-entered.
DROP INDEX IF EXISTS certificates_credential_unique;
CREATE UNIQUE INDEX certificates_credential_unique ON certificates (holder_id, type_id, credential_id)
  WHERE credential_id <> '' AND status IN ('PENDING', 'VERIFIED');

ALTER TABLE certificate_types
  ADD COLUMN IF NOT EXISTS default_xp SMALLINT NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE certificate_types ADD CONSTRAINT certificate_types_default_xp_range CHECK (default_xp BETWEEN 0 AND 1000);
ALTER TABLE certificate_types ADD CONSTRAINT certificate_types_audience_check CHECK (audience IN ('STUDENT', 'TEACHER', 'ALL'));

-- Suggested XP differs by certificate: the reviewer may change it, with a reason.
UPDATE certificate_types SET default_xp = v.xp, audience = v.audience
FROM (VALUES
  ('IELTS', 60, 'ALL'), ('CEFR_ENGLISH', 45, 'ALL'), ('TOEFL', 60, 'ALL'), ('NATIONAL_LANGUAGE', 45, 'ALL'),
  ('TORFL', 40, 'ALL'), ('TOPIK', 40, 'ALL'), ('HSK', 40, 'ALL'), ('JLPT', 40, 'ALL'), ('GERMAN_FRENCH', 40, 'ALL'),
  ('NATIONAL_SUBJECT', 50, 'ALL'), ('SAT', 70, 'STUDENT'), ('OLYMPIAD_DIPLOMA', 60, 'STUDENT'),
  ('IT_CERTIFICATE', 30, 'ALL'), ('ARTS_SPORTS', 25, 'ALL'), ('OTHER', 15, 'ALL')
) AS v(code, xp, audience)
WHERE certificate_types.code = v.code;

INSERT INTO certificate_types (id, code, name, category, level_hint, validity_months, skill_id, sort_order, default_xp, audience) VALUES
  ('52000000-0000-4000-8000-000000000016', 'TEACHER_CATEGORY', 'Malaka toifasi (attestatsiya)', 'OTHER', 'Oliy, birinchi, ikkinchi toifa', 60, NULL, 16, 60, 'TEACHER'),
  ('52000000-0000-4000-8000-000000000017', 'PROFESSIONAL_DEVELOPMENT', 'Malaka oshirish kursi', 'OTHER', 'Kurs nomi va soati', 36, NULL, 17, 25, 'TEACHER'),
  ('52000000-0000-4000-8000-000000000018', 'PEDAGOGICAL_AWARD', 'Pedagogik tanlov yoki mukofot', 'OTHER', 'Bosqich va o‘rin', NULL, NULL, 18, 50, 'TEACHER'),
  ('52000000-0000-4000-8000-000000000019', 'METHODICAL_WORK', 'Metodik qo‘llanma yoki ilmiy maqola', 'OTHER', 'Nashr yoki jurnal nomi', NULL, NULL, 19, 40, 'TEACHER')
ON CONFLICT (code) DO NOTHING;

UPDATE certificates c SET xp_suggested = t.default_xp FROM certificate_types t WHERE t.id = c.type_id AND c.xp_suggested = 0;

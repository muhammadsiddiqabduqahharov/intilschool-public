-- Certificates earn XP by their level (shared/certificate-xp.ts), and a national
-- certificate names its subject, since Ona tili earns on its own scale.
-- An admin may change a type's XP table on the "XP mezonlari" tab; the changed
-- table is kept in certificate_types.xp_scale (NULL = the default in code).
--
-- Every statement is idempotent: the live database already received the
-- subject column and settings from an earlier deployment (0040), and running
-- this again there changes nothing. Past XP stays as awarded.

ALTER TABLE certificates ADD COLUMN IF NOT EXISTS subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL;
ALTER TABLE certificate_types ADD COLUMN IF NOT EXISTS xp_scale JSONB;

-- The old fixed level rules are replaced by the scale on each certificate.
UPDATE xp_rules SET is_active = FALSE WHERE category = 'CERTIFICATE' AND code <> 'CERTIFICATE_VERIFIED' AND is_active;

UPDATE certificate_types SET level_hint = 'C, C+, B, B+, A, A+' WHERE code = 'NATIONAL_SUBJECT';
UPDATE certificate_types SET level_hint = 'C – A+ yoki B2, C1' WHERE code = 'NATIONAL_LANGUAGE';
UPDATE certificate_types SET level_hint = '5.5 – 9.0' WHERE code = 'IELTS';
UPDATE certificate_types SET level_hint = '1200 – 1600' WHERE code = 'SAT';
UPDATE certificate_types SET level_hint = 'B2 – C2' WHERE code IN ('CEFR_ENGLISH', 'TORFL', 'GERMAN_FRENCH');
UPDATE certificate_types SET level_hint = '46 – 120' WHERE code = 'TOEFL';
UPDATE certificate_types SET level_hint = '4 – 6' WHERE code = 'TOPIK';
UPDATE certificate_types SET level_hint = '4 – 9' WHERE code = 'HSK';
UPDATE certificate_types SET level_hint = 'N2, N1' WHERE code = 'JLPT';
UPDATE certificate_types SET level_hint = '3 – 5' WHERE code = 'AP_EXAM';
UPDATE certificate_types SET level_hint = 'Bosqich va o‘rin' WHERE code IN ('OLYMPIAD_DIPLOMA', 'ARTS_SPORTS');
UPDATE certificate_types SET level_hint = 'Boshlang‘ich, o‘rta, professional' WHERE code = 'IT_CERTIFICATE';

-- 0043_update_certificate_level_hints.sql
-- Update certificate level hints to show only qualifying bands that award XP

UPDATE certificate_types SET level_hint = 'C, C+, B, B+, A, A+' WHERE code = 'NATIONAL_SUBJECT';
UPDATE certificate_types SET level_hint = 'C – A+ yoki B1, B2, C1' WHERE code = 'NATIONAL_LANGUAGE';
UPDATE certificate_types SET level_hint = '1.0 – 9.0' WHERE code = 'IELTS';
UPDATE certificate_types SET level_hint = '400 – 1600' WHERE code = 'SAT';
UPDATE certificate_types SET level_hint = 'A1 – C2' WHERE code IN ('CEFR_ENGLISH', 'TORFL', 'GERMAN_FRENCH');
UPDATE certificate_types SET level_hint = '0 – 120' WHERE code = 'TOEFL';
UPDATE certificate_types SET level_hint = '1 – 6' WHERE code = 'TOPIK';
UPDATE certificate_types SET level_hint = '1 – 9' WHERE code = 'HSK';
UPDATE certificate_types SET level_hint = 'N5 – N1' WHERE code = 'JLPT';
UPDATE certificate_types SET level_hint = '1 – 5' WHERE code = 'AP_EXAM';
UPDATE certificate_types SET level_hint = 'Bosqich va o‘rin' WHERE code IN ('OLYMPIAD_DIPLOMA', 'ARTS_SPORTS');
UPDATE certificate_types SET level_hint = 'Boshlang‘ich, o‘rta, professional' WHERE code = 'IT_CERTIFICATE';

-- Skills, abilities and certificates. The school assesses competencies with
-- evidence, not marks: there is no grade, score scale or class journal here.
-- Additive only; apply to a restored copy first.

CREATE TABLE skill_domains (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z_]{2,40}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#0b3a78' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE skills (
  id UUID PRIMARY KEY,
  domain_id UUID NOT NULL REFERENCES skill_domains(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{2,60}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description TEXT NOT NULL DEFAULT '',
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX skills_domain ON skills (domain_id, sort_order);

CREATE TABLE certificate_types (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{2,40}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  category TEXT NOT NULL CHECK (category IN ('LANGUAGE', 'SUBJECT', 'OLYMPIAD', 'DIGITAL', 'ARTS_SPORTS', 'OTHER')),
  level_hint TEXT NOT NULL DEFAULT '',
  validity_months SMALLINT CHECK (validity_months IS NULL OR validity_months BETWEEN 1 AND 120),
  skill_id UUID REFERENCES skills(id) ON DELETE SET NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE certificates (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type_id UUID NOT NULL REFERENCES certificate_types(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  issuer TEXT NOT NULL DEFAULT '' CHECK (char_length(issuer) <= 160),
  result TEXT NOT NULL DEFAULT '' CHECK (char_length(result) <= 60),
  credential_id TEXT NOT NULL DEFAULT '' CHECK (char_length(credential_id) <= 120),
  issued_on DATE NOT NULL,
  expires_on DATE,
  image_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  review_note TEXT NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 1000),
  submitted_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_on IS NULL OR expires_on >= issued_on)
);
CREATE INDEX certificates_student ON certificates (student_id, issued_on DESC);
CREATE INDEX certificates_queue ON certificates (status, created_at);
CREATE INDEX certificates_expiry ON certificates (expires_on) WHERE status = 'VERIFIED' AND expires_on IS NOT NULL;
-- The same credential cannot be registered twice for one student while it is live.
CREATE UNIQUE INDEX certificates_credential_unique ON certificates (student_id, type_id, credential_id)
  WHERE credential_id <> '' AND status <> 'REJECTED';

CREATE TABLE skill_assessments (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  skill_id UUID NOT NULL REFERENCES skills(id) ON DELETE RESTRICT,
  level SMALLINT NOT NULL CHECK (level BETWEEN 1 AND 5),
  evidence TEXT NOT NULL CHECK (char_length(evidence) BETWEEN 10 AND 1000),
  source TEXT NOT NULL CHECK (source IN ('OBSERVATION', 'PROJECT', 'COMPETITION', 'CERTIFICATE')),
  certificate_id UUID REFERENCES certificates(id) ON DELETE SET NULL,
  assessed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assessed_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (source <> 'CERTIFICATE' OR certificate_id IS NOT NULL)
);
CREATE INDEX skill_assessments_student ON skill_assessments (student_id, skill_id, assessed_on DESC, created_at DESC);
CREATE INDEX skill_assessments_recent ON skill_assessments (assessed_on DESC);

INSERT INTO skill_domains (id, code, name, description, color, sort_order) VALUES
  ('50000000-0000-4000-8000-000000000001', 'ACADEMIC', 'Fan va tadqiqot', 'Fan bilimlarini qo‘llash, masala yechish va tadqiqot.', '#1d5fbf', 1),
  ('50000000-0000-4000-8000-000000000002', 'LANGUAGE', 'Tillar', 'Ona tili va chet tillarida erkin muloqot.', '#0f766e', 2),
  ('50000000-0000-4000-8000-000000000003', 'DIGITAL', 'Raqamli savodxonlik', 'Dasturlash, raqamli vositalar va xavfsiz internet.', '#0e7490', 3),
  ('50000000-0000-4000-8000-000000000004', 'THINKING', 'Fikrlash', 'Tanqidiy, mantiqiy va ijodiy fikrlash.', '#6d28d9', 4),
  ('50000000-0000-4000-8000-000000000005', 'COMMUNICATION', 'Muloqot', 'Nutq, taqdimot, munozara va yozma muloqot.', '#b45309', 5),
  ('50000000-0000-4000-8000-000000000006', 'LEADERSHIP', 'Liderlik va jamoa', 'Tashabbus, jamoada ishlash va loyiha yuritish.', '#be123c', 6),
  ('50000000-0000-4000-8000-000000000007', 'CITIZENSHIP', 'Ijtimoiy faollik', 'Volontyorlik, mas’uliyat va jamiyatga foyda.', '#15803d', 7),
  ('50000000-0000-4000-8000-000000000008', 'WELLBEING', 'Sport va salomatlik', 'Sport natijalari va sog‘lom turmush tarzi.', '#4d7c0f', 8);

INSERT INTO skills (id, domain_id, code, name, description, sort_order) VALUES
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'RESEARCH', 'Tadqiqot olib borish', 'Savol qo‘yadi, manba to‘playdi, xulosa chiqaradi.', 1),
  ('51000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001', 'PROBLEM_SOLVING', 'Masala yechish', 'Nostandart masalaga yechim yo‘lini topadi.', 2),
  ('51000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', 'SCIENTIFIC_WRITING', 'Ilmiy yozish', 'Natijani aniq va asosli bayon qiladi.', 3),
  ('51000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000002', 'ENGLISH', 'Ingliz tili', 'Og‘zaki va yozma muloqot.', 1),
  ('51000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000002', 'RUSSIAN', 'Rus tili', 'Og‘zaki va yozma muloqot.', 2),
  ('51000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000002', 'UZBEK_LITERARY', 'O‘zbek adabiy tili', 'Savodli yozish va ravon nutq.', 3),
  ('51000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000003', 'PROGRAMMING', 'Dasturlash', 'Algoritm tuzadi va ishlaydigan dastur yozadi.', 1),
  ('51000000-0000-4000-8000-000000000008', '50000000-0000-4000-8000-000000000003', 'DIGITAL_TOOLS', 'Raqamli vositalar', 'Hujjat, jadval, taqdimot va onlayn vositalar.', 2),
  ('51000000-0000-4000-8000-000000000009', '50000000-0000-4000-8000-000000000003', 'ONLINE_SAFETY', 'Xavfsiz internet madaniyati', 'Shaxsiy ma’lumot va manbalarni to‘g‘ri baholaydi.', 3),
  ('51000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000004', 'CRITICAL_THINKING', 'Tanqidiy fikrlash', 'Dalilni baholaydi, xatoni topadi.', 1),
  ('51000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000004', 'LOGIC', 'Mantiqiy fikrlash', 'Izchil va asosli mulohaza yuritadi.', 2),
  ('51000000-0000-4000-8000-000000000012', '50000000-0000-4000-8000-000000000004', 'CREATIVITY', 'Ijodkorlik', 'Yangi g‘oya va yechim taklif qiladi.', 3),
  ('51000000-0000-4000-8000-000000000013', '50000000-0000-4000-8000-000000000005', 'PUBLIC_SPEAKING', 'Nutq va taqdimot', 'Auditoriya oldida ishonch bilan so‘zlaydi.', 1),
  ('51000000-0000-4000-8000-000000000014', '50000000-0000-4000-8000-000000000005', 'DEBATE', 'Munozara', 'Pozitsiyani dalil bilan himoya qiladi.', 2),
  ('51000000-0000-4000-8000-000000000015', '50000000-0000-4000-8000-000000000005', 'WRITTEN_COMMUNICATION', 'Yozma muloqot', 'Maqsadga mos, aniq matn yozadi.', 3),
  ('51000000-0000-4000-8000-000000000016', '50000000-0000-4000-8000-000000000006', 'TEAMWORK', 'Jamoada ishlash', 'Rolni bajaradi, boshqalar bilan kelishadi.', 1),
  ('51000000-0000-4000-8000-000000000017', '50000000-0000-4000-8000-000000000006', 'INITIATIVE', 'Tashabbus va yetakchilik', 'Ishni boshlaydi va boshqalarni ergashtiradi.', 2),
  ('51000000-0000-4000-8000-000000000018', '50000000-0000-4000-8000-000000000006', 'PROJECT_MANAGEMENT', 'Loyiha yuritish', 'Reja tuzadi, muddatga yetkazadi.', 3),
  ('51000000-0000-4000-8000-000000000019', '50000000-0000-4000-8000-000000000007', 'VOLUNTEERING', 'Volontyorlik', 'Jamoat ishlarida muntazam qatnashadi.', 1),
  ('51000000-0000-4000-8000-000000000020', '50000000-0000-4000-8000-000000000007', 'RESPONSIBILITY', 'Mas’uliyat', 'Va’dasini bajaradi, qoidaga amal qiladi.', 2),
  ('51000000-0000-4000-8000-000000000021', '50000000-0000-4000-8000-000000000008', 'SPORT', 'Sport natijalari', 'Musobaqalarda qatnashadi va natija ko‘rsatadi.', 1),
  ('51000000-0000-4000-8000-000000000022', '50000000-0000-4000-8000-000000000008', 'HEALTHY_LIFESTYLE', 'Sog‘lom turmush', 'Kun tartibi va sog‘lom odatlarga amal qiladi.', 2);

INSERT INTO certificate_types (id, code, name, category, level_hint, validity_months, skill_id, sort_order) VALUES
  ('52000000-0000-4000-8000-000000000001', 'IELTS', 'IELTS', 'LANGUAGE', '4.0–9.0', 24, '51000000-0000-4000-8000-000000000004', 1),
  ('52000000-0000-4000-8000-000000000002', 'CEFR_ENGLISH', 'CEFR (ingliz tili, multilevel)', 'LANGUAGE', 'A1–C2', 24, '51000000-0000-4000-8000-000000000004', 2),
  ('52000000-0000-4000-8000-000000000003', 'TOEFL', 'TOEFL iBT', 'LANGUAGE', '0–120', 24, '51000000-0000-4000-8000-000000000004', 3),
  ('52000000-0000-4000-8000-000000000004', 'NATIONAL_LANGUAGE', 'Milliy sertifikat (til)', 'LANGUAGE', 'B1–C1', 36, NULL, 4),
  ('52000000-0000-4000-8000-000000000005', 'TORFL', 'TORFL (rus tili)', 'LANGUAGE', 'A1–C2', NULL, '51000000-0000-4000-8000-000000000005', 5),
  ('52000000-0000-4000-8000-000000000006', 'TOPIK', 'TOPIK (koreys tili)', 'LANGUAGE', '1–6', 24, NULL, 6),
  ('52000000-0000-4000-8000-000000000007', 'HSK', 'HSK (xitoy tili)', 'LANGUAGE', '1–6', 24, NULL, 7),
  ('52000000-0000-4000-8000-000000000008', 'JLPT', 'JLPT (yapon tili)', 'LANGUAGE', 'N5–N1', NULL, NULL, 8),
  ('52000000-0000-4000-8000-000000000009', 'GERMAN_FRENCH', 'Goethe / DELF (nemis, fransuz)', 'LANGUAGE', 'A1–C2', NULL, NULL, 9),
  ('52000000-0000-4000-8000-000000000010', 'NATIONAL_SUBJECT', 'Milliy sertifikat (fan)', 'SUBJECT', 'C, B, B+, A, A+', 36, '51000000-0000-4000-8000-000000000002', 10),
  ('52000000-0000-4000-8000-000000000011', 'SAT', 'SAT', 'SUBJECT', '400–1600', 60, '51000000-0000-4000-8000-000000000002', 11),
  ('52000000-0000-4000-8000-000000000012', 'OLYMPIAD_DIPLOMA', 'Olimpiada diplomi', 'OLYMPIAD', 'Tuman → xalqaro, 1–3-o‘rin', NULL, '51000000-0000-4000-8000-000000000002', 12),
  ('52000000-0000-4000-8000-000000000013', 'IT_CERTIFICATE', 'IT sertifikati (Cisco, Microsoft, Google…)', 'DIGITAL', 'Kurs yoki imtihon darajasi', 36, '51000000-0000-4000-8000-000000000007', 13),
  ('52000000-0000-4000-8000-000000000014', 'ARTS_SPORTS', 'Sport yoki san’at guvohnomasi', 'ARTS_SPORTS', 'Razryad, unvon yoki o‘rin', NULL, '51000000-0000-4000-8000-000000000021', 14),
  ('52000000-0000-4000-8000-000000000015', 'OTHER', 'Boshqa sertifikat', 'OTHER', '', NULL, NULL, 15);

-- The school never used marks. Remove the unused grade import tables, but only
-- when they are empty, so no record can be lost by this migration.
DO $$
BEGIN
  IF to_regclass('public.grades') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM grades) THEN
    DROP TABLE grades;
  END IF;
  IF to_regclass('public.grades') IS NULL AND to_regclass('public.grade_import_batches') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM grade_import_batches) THEN
    DROP TABLE grade_import_batches;
  END IF;
END $$;

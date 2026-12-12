CREATE TABLE grade_import_batches (
  id UUID PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_checksum TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VALIDATED', 'IMPORTED', 'FAILED')),
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  error_count INTEGER NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  validation_report JSONB NOT NULL DEFAULT '{}'::JSONB,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE grades (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  teacher_id UUID REFERENCES users(id) ON DELETE SET NULL,
  academic_year TEXT NOT NULL,
  term_key TEXT NOT NULL,
  assessment_name TEXT NOT NULL,
  grade_value TEXT NOT NULL,
  score NUMERIC(7,2),
  max_score NUMERIC(7,2),
  source_batch_id UUID REFERENCES grade_import_batches(id) ON DELETE SET NULL,
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (score IS NULL OR score >= 0),
  CHECK (max_score IS NULL OR max_score > 0),
  CHECK (score IS NULL OR max_score IS NULL OR score <= max_score)
);

CREATE INDEX idx_grades_student_subject ON grades (student_id, subject_id, recorded_at DESC);
CREATE INDEX idx_grades_class_term ON grades (class_id, term_key, subject_id);
CREATE INDEX idx_grade_imports_created_at ON grade_import_batches (created_at DESC);

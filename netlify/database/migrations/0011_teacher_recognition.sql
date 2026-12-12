CREATE TABLE IF NOT EXISTS teacher_awards (
  id UUID PRIMARY KEY,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  award_type TEXT NOT NULL CHECK (award_type IN ('MONTHLY', 'YEARLY')),
  period_key TEXT NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  awarded_at DATE NOT NULL,
  awarded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (award_type, period_key),
  CHECK (
    (award_type = 'MONTHLY' AND period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
    OR
    (award_type = 'YEARLY' AND period_key ~ '^[0-9]{4}$')
  )
);

CREATE INDEX IF NOT EXISTS idx_teacher_awards_teacher_period
  ON teacher_awards (teacher_id, period_key DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_awards_awarded_at
  ON teacher_awards (awarded_at DESC);

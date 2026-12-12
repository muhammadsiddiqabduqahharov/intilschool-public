-- "Eng odobli o‘quvchi" nomination.
--  * the administrator appoints nominators: for one class, or for the whole school;
--  * each class names its 3 best-mannered students per period (month or academic year);
--  * the school names its 5 best-mannered students per period.
-- Additive only.

CREATE TABLE IF NOT EXISTS conduct_nominators (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- NULL: the whole school (every class board and the school TOP-5).
  class_id UUID REFERENCES classes(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS conduct_nominators_scope
  ON conduct_nominators (user_id, COALESCE(class_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE IF NOT EXISTS conduct_nominations (
  id UUID PRIMARY KEY,
  -- 'YYYY-MM' for a month, 'YYYY' for the academic year starting in September of YYYY.
  period_key TEXT NOT NULL CHECK (period_key ~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$'),
  scope TEXT NOT NULL CHECK (scope IN ('CLASS', 'SCHOOL')),
  class_id UUID REFERENCES classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place SMALLINT NOT NULL,
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  nominated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (scope = 'CLASS' AND class_id IS NOT NULL AND place BETWEEN 1 AND 3)
    OR
    (scope = 'SCHOOL' AND class_id IS NULL AND place BETWEEN 1 AND 5)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS conduct_nominations_class_place
  ON conduct_nominations (period_key, class_id, place) WHERE scope = 'CLASS';
CREATE UNIQUE INDEX IF NOT EXISTS conduct_nominations_class_student
  ON conduct_nominations (period_key, student_id) WHERE scope = 'CLASS';
CREATE UNIQUE INDEX IF NOT EXISTS conduct_nominations_school_place
  ON conduct_nominations (period_key, place) WHERE scope = 'SCHOOL';
CREATE UNIQUE INDEX IF NOT EXISTS conduct_nominations_school_student
  ON conduct_nominations (period_key, student_id) WHERE scope = 'SCHOOL';
CREATE INDEX IF NOT EXISTS conduct_nominations_student
  ON conduct_nominations (student_id, period_key DESC);

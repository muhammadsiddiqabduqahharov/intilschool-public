ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS co_teacher_id UUID REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE timetable_entries
  DROP CONSTRAINT IF EXISTS timetable_entries_different_teachers;

ALTER TABLE timetable_entries
  ADD CONSTRAINT timetable_entries_different_teachers
  CHECK (co_teacher_id IS NULL OR co_teacher_id <> teacher_id);

CREATE INDEX IF NOT EXISTS idx_timetable_co_teacher_day
  ON timetable_entries (co_teacher_id, weekday);

-- The primary-teacher unique constraint already protects the main teacher.
-- This trigger also protects all primary/second-teacher combinations.
CREATE OR REPLACE FUNCTION ensure_timetable_teacher_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM timetable_entries existing
    WHERE existing.id <> NEW.id
      AND existing.weekday = NEW.weekday
      AND existing.time_slot_id = NEW.time_slot_id
      AND (
        existing.co_teacher_id = NEW.teacher_id
        OR (
          NEW.co_teacher_id IS NOT NULL
          AND (existing.teacher_id = NEW.co_teacher_id OR existing.co_teacher_id = NEW.co_teacher_id)
        )
      )
  ) THEN
    RAISE EXCEPTION 'Teacher is already assigned at this time'
      USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_timetable_teacher_availability ON timetable_entries;

CREATE TRIGGER check_timetable_teacher_availability
  BEFORE INSERT OR UPDATE OF teacher_id, co_teacher_id, weekday, time_slot_id
  ON timetable_entries
  FOR EACH ROW
  EXECUTE FUNCTION ensure_timetable_teacher_availability();

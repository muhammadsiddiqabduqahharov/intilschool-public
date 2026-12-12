-- Keep existing primary-teacher uniqueness compatible with INSERT ... ON CONFLICT,
-- while checking conflicts introduced by the optional second teacher.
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

-- Lesson times can be adjusted per entry while the period still provides the
-- weekly-grid position. Existing entries continue to use the slot defaults.
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS custom_start_time TIME,
  ADD COLUMN IF NOT EXISTS custom_end_time TIME;

ALTER TABLE timetable_entries
  DROP CONSTRAINT IF EXISTS timetable_entries_custom_time_pair;

ALTER TABLE timetable_entries
  ADD CONSTRAINT timetable_entries_custom_time_pair CHECK (
    (custom_start_time IS NULL AND custom_end_time IS NULL)
    OR
    (custom_start_time IS NOT NULL AND custom_end_time IS NOT NULL AND custom_end_time > custom_start_time)
  );

INSERT INTO time_slots (id, period_number, start_time, end_time)
VALUES ('30000000-0000-4000-8000-000000000009', 9, '16:00', '16:45')
ON CONFLICT (period_number) DO NOTHING;

-- Protect a class and every primary/secondary teacher from overlapping
-- lessons, including lessons whose custom times span two different periods.
CREATE OR REPLACE FUNCTION ensure_timetable_teacher_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  new_start TIME;
  new_end TIME;
BEGIN
  SELECT
    COALESCE(NEW.custom_start_time, slot.start_time),
    COALESCE(NEW.custom_end_time, slot.end_time)
  INTO new_start, new_end
  FROM time_slots slot
  WHERE slot.id = NEW.time_slot_id;

  IF new_start IS NULL OR new_end IS NULL OR new_end <= new_start THEN
    RAISE EXCEPTION 'Lesson time range is invalid'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM timetable_entries existing
    JOIN time_slots existing_slot ON existing_slot.id = existing.time_slot_id
    WHERE existing.id <> NEW.id
      AND existing.weekday = NEW.weekday
      AND COALESCE(existing.custom_start_time, existing_slot.start_time) < new_end
      AND COALESCE(existing.custom_end_time, existing_slot.end_time) > new_start
      AND (
        existing.class_id = NEW.class_id
        OR existing.teacher_id = NEW.teacher_id
        OR existing.co_teacher_id = NEW.teacher_id
        OR (
          NEW.co_teacher_id IS NOT NULL
          AND (existing.teacher_id = NEW.co_teacher_id OR existing.co_teacher_id = NEW.co_teacher_id)
        )
      )
  ) THEN
    RAISE EXCEPTION 'Class or teacher is already assigned during this time range'
      USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_timetable_teacher_availability ON timetable_entries;

CREATE TRIGGER check_timetable_teacher_availability
  BEFORE INSERT OR UPDATE OF class_id, teacher_id, co_teacher_id, weekday, time_slot_id, custom_start_time, custom_end_time
  ON timetable_entries
  FOR EACH ROW
  EXECUTE FUNCTION ensure_timetable_teacher_availability();

CREATE TABLE IF NOT EXISTS club_schedule_entries (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  category TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  class_id UUID REFERENCES classes(id) ON DELETE RESTRICT,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  room TEXT NOT NULL DEFAULT '' CHECK (char_length(room) <= 40),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_club_schedule_class_day_time
  ON club_schedule_entries (class_id, weekday, start_time);

CREATE INDEX IF NOT EXISTS idx_club_schedule_teacher_day_time
  ON club_schedule_entries (teacher_id, weekday, start_time);


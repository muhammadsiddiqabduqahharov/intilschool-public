-- One canonical bell schedule per school. Ordinary breaks are intentionally
-- fixed at five minutes; only the long-break placement/duration differs by
-- grade group.
CREATE TABLE IF NOT EXISTS bell_schedule_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton = TRUE),
  first_lesson_start TIME NOT NULL DEFAULT '08:30',
  lesson_duration_minutes SMALLINT NOT NULL DEFAULT 45 CHECK (lesson_duration_minutes BETWEEN 20 AND 120),
  regular_break_minutes SMALLINT NOT NULL DEFAULT 5 CHECK (regular_break_minutes = 5),
  period_count SMALLINT NOT NULL DEFAULT 8 CHECK (period_count BETWEEN 1 AND 12),
  period_durations SMALLINT[] NOT NULL DEFAULT ARRAY[45,45,45,45,45,45,45,45]::SMALLINT[],
  junior_grades SMALLINT[] NOT NULL DEFAULT ARRAY[5,6,7,8]::SMALLINT[],
  junior_big_break_after SMALLINT NOT NULL DEFAULT 3 CHECK (junior_big_break_after BETWEEN 1 AND 11),
  junior_big_break_minutes SMALLINT NOT NULL DEFAULT 45 CHECK (junior_big_break_minutes BETWEEN 5 AND 180),
  senior_grades SMALLINT[] NOT NULL DEFAULT ARRAY[9,10,11]::SMALLINT[],
  senior_big_break_after SMALLINT NOT NULL DEFAULT 4 CHECK (senior_big_break_after BETWEEN 1 AND 11),
  senior_big_break_minutes SMALLINT NOT NULL DEFAULT 45 CHECK (senior_big_break_minutes BETWEEN 5 AND 180),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO bell_schedule_settings (singleton) VALUES (TRUE)
ON CONFLICT (singleton) DO NOTHING;

-- All timetable rows now follow their grade group's canonical schedule. The
-- API keeps these resolved times in custom_* so every existing dashboard,
-- clash trigger and daily-operations query observes the same real clock time.
-- Updating the rows one-by-one while the clash trigger is active can report a
-- false collision with a row that has not been moved yet, so validate the
-- complete result after the set-based update and then restore the trigger.
DROP TRIGGER IF EXISTS check_timetable_teacher_availability ON timetable_entries;

UPDATE timetable_entries entry
SET custom_start_time = calculated.start_time,
    custom_end_time = calculated.end_time
FROM (
  SELECT
    te.id,
    (
      settings.first_lesson_start
      + (
        ((slot.period_number - 1) * settings.lesson_duration_minutes)
        + ((slot.period_number - 1) * settings.regular_break_minutes)
        + CASE
            WHEN cls.grade = ANY(settings.junior_grades) AND slot.period_number > settings.junior_big_break_after
              THEN settings.junior_big_break_minutes - settings.regular_break_minutes
            WHEN cls.grade = ANY(settings.senior_grades) AND slot.period_number > settings.senior_big_break_after
              THEN settings.senior_big_break_minutes - settings.regular_break_minutes
            ELSE 0
          END
      ) * INTERVAL '1 minute'
    )::TIME AS start_time,
    (
      settings.first_lesson_start
      + (
        (slot.period_number * settings.lesson_duration_minutes)
        + ((slot.period_number - 1) * settings.regular_break_minutes)
        + CASE
            WHEN cls.grade = ANY(settings.junior_grades) AND slot.period_number > settings.junior_big_break_after
              THEN settings.junior_big_break_minutes - settings.regular_break_minutes
            WHEN cls.grade = ANY(settings.senior_grades) AND slot.period_number > settings.senior_big_break_after
              THEN settings.senior_big_break_minutes - settings.regular_break_minutes
            ELSE 0
          END
      ) * INTERVAL '1 minute'
    )::TIME AS end_time
  FROM timetable_entries te
  JOIN classes cls ON cls.id = te.class_id
  JOIN time_slots slot ON slot.id = te.time_slot_id
  CROSS JOIN bell_schedule_settings settings
) calculated
WHERE entry.id = calculated.id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM timetable_entries left_entry
    JOIN timetable_entries right_entry
      ON left_entry.id < right_entry.id
     AND left_entry.weekday = right_entry.weekday
     AND left_entry.custom_start_time < right_entry.custom_end_time
     AND left_entry.custom_end_time > right_entry.custom_start_time
    WHERE left_entry.class_id = right_entry.class_id
       OR left_entry.teacher_id = right_entry.teacher_id
       OR left_entry.teacher_id = right_entry.co_teacher_id
       OR left_entry.co_teacher_id = right_entry.teacher_id
       OR (left_entry.co_teacher_id IS NOT NULL AND left_entry.co_teacher_id = right_entry.co_teacher_id)
  ) THEN
    RAISE EXCEPTION 'Canonical bell schedule creates a class or teacher conflict';
  END IF;
END $$;

CREATE TRIGGER check_timetable_teacher_availability
  BEFORE INSERT OR UPDATE OF class_id, teacher_id, co_teacher_id, weekday, time_slot_id, custom_start_time, custom_end_time
  ON timetable_entries
  FOR EACH ROW
  EXECUTE FUNCTION ensure_timetable_teacher_availability();

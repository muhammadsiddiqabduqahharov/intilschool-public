-- Additive and corrective only. Apply to an isolated restored copy first.

-- 1. A student belongs to exactly one class per academic year. The original key
-- included class_id, so a mid-year transfer produced two rows and the league
-- history query (LIMIT 1) then picked one of them arbitrarily.
DELETE FROM class_enrollment_history current
WHERE current.ctid NOT IN (
  SELECT DISTINCT ON (student_id, academic_year) ctid
  FROM class_enrollment_history
  ORDER BY student_id, academic_year, recorded_at DESC, ctid DESC
);

DO $$
DECLARE primary_key_name TEXT;
BEGIN
  SELECT conname INTO primary_key_name
  FROM pg_constraint
  WHERE conrelid = 'class_enrollment_history'::regclass AND contype = 'p';
  IF primary_key_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE class_enrollment_history DROP CONSTRAINT %I', primary_key_name);
  END IF;
END $$;

ALTER TABLE class_enrollment_history
  ADD CONSTRAINT class_enrollment_history_pkey PRIMARY KEY (student_id, academic_year);

-- 2. Migration 0003 attached this CHECK to ADD COLUMN IF NOT EXISTS. The column
-- already existed from 0001, so the whole clause was skipped and the constraint
-- was never created.
UPDATE podcast_episodes SET duration_minutes = NULL
WHERE duration_minutes IS NOT NULL AND duration_minutes <= 0;

ALTER TABLE podcast_episodes
  DROP CONSTRAINT IF EXISTS podcast_episodes_duration_minutes_check;

ALTER TABLE podcast_episodes
  ADD CONSTRAINT podcast_episodes_duration_minutes_check
  CHECK (duration_minutes IS NULL OR duration_minutes > 0);

-- 3. Two writers kept overwriting each other in attendance_summaries: the
-- league screen's manual entry and the automatic recount from lesson_attendance.
-- Mark the manual rows so a later lesson save cannot silently discard a
-- correction an administrator made on purpose.
ALTER TABLE attendance_summaries
  ADD COLUMN IF NOT EXISTS manual_override BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. The substitution guard ran on every users UPDATE, including the
-- last_login_at write that every successful login performs. One invalid future
-- substitution therefore blocked every login, password change and profile edit
-- until that date passed. Only role, status and archived_at can invalidate a
-- substitution, so restrict the trigger to those columns.
DROP TRIGGER IF EXISTS check_user_substitutions ON users;

CREATE CONSTRAINT TRIGGER check_user_substitutions
  AFTER UPDATE OF role, status, archived_at ON users
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION validate_future_substitutions();

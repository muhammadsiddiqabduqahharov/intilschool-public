-- Optional two-shift schedule support: grades in second_shift_grades attend
-- starting from second_shift_period_from at second_shift_start (e.g. 13:15),
-- while all other grades attend shift 1 (e.g. 08:00–13:05).

ALTER TABLE bell_schedule_settings
  ADD COLUMN IF NOT EXISTS second_shift_period_from SMALLINT
    CHECK (second_shift_period_from IS NULL OR second_shift_period_from BETWEEN 2 AND 12),
  ADD COLUMN IF NOT EXISTS second_shift_start TIME,
  ADD COLUMN IF NOT EXISTS second_shift_grades SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[];

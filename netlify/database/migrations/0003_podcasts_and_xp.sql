ALTER TABLE podcast_episodes
  DROP CONSTRAINT IF EXISTS podcast_episodes_month_key_key;

ALTER TABLE podcast_episodes
  ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS duration_minutes SMALLINT CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_podcast_episodes_month_status
  ON podcast_episodes (month_key DESC, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_achievements_student_month
  ON student_achievements (student_id, month_key, status);

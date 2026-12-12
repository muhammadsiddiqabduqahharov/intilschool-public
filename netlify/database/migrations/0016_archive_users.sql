ALTER TABLE users
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_active_directory
  ON users (role, class_id, full_name)
  WHERE archived_at IS NULL;

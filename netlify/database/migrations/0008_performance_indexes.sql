-- Hot paths used by session validation, roster pickers and yearly XP reports.
-- All statements are idempotent so local and deployed databases can migrate safely.

CREATE INDEX IF NOT EXISTS idx_sessions_idle_expiry
  ON sessions (idle_expires_at);

CREATE INDEX IF NOT EXISTS idx_login_attempts_attempted_at
  ON login_attempts (attempted_at);

CREATE INDEX IF NOT EXISTS idx_classes_active_order
  ON classes (grade, section)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_users_active_students_class_name
  ON users (class_id, full_name)
  WHERE role = 'STUDENT' AND status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_attendance_month_student
  ON attendance_summaries (month_key, student_id);

CREATE INDEX IF NOT EXISTS idx_library_month_student
  ON library_summaries (month_key, student_id);

CREATE INDEX IF NOT EXISTS idx_achievements_approved_month_student
  ON student_achievements (month_key, student_id)
  WHERE status = 'APPROVED';

ALTER TABLE xp_rules
  DROP CONSTRAINT IF EXISTS xp_rules_category_check;

ALTER TABLE xp_rules
  ADD CONSTRAINT xp_rules_category_check
  CHECK (category IN ('CERTIFICATE', 'OLYMPIAD', 'CHARACTER', 'ZAKOVAT', 'TEACHER_CHOICE', 'MANUAL'));

INSERT INTO xp_rules (id, category, code, label, xp, priority, metadata, is_active)
VALUES (
  '40000000-0000-4000-8000-000000000027',
  'MANUAL',
  'MANUAL_AWARD',
  'Erkin XP mukofoti',
  0,
  1,
  '{"customXp":true}'::JSONB,
  TRUE
)
ON CONFLICT (code) DO UPDATE SET
  category = EXCLUDED.category,
  label = EXCLUDED.label,
  metadata = EXCLUDED.metadata,
  is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_achievements_awarded_by_date
  ON student_achievements (awarded_by, created_at DESC);

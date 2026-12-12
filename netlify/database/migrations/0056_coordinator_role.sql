-- Add the COORDINATOR role for achievements, olympiad results, certificates, skills, and portfolio management.
-- Safely replaces the inline CHECK constraint on users.role in both public and per-school schemas.

DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'users'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT IF EXISTS %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('ADMIN', 'STAFF', 'COORDINATOR', 'TEACHER', 'STUDENT'));

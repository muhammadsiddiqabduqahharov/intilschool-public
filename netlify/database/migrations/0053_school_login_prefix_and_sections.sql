-- Expand allowed class sections (A, B, V, G, D, E, ...) and add per-school login prefixes
-- so every school's accounts and class labels stay isolated and unambiguous on login.

DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'classes'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%section%'
  LOOP
    EXECUTE format('ALTER TABLE classes DROP CONSTRAINT IF EXISTS %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE classes
  ADD CONSTRAINT classes_section_check
  CHECK (section IN ('A', 'B', 'V', 'G', 'D', 'E', 'J', 'Z', 'I', 'K', 'F'));

ALTER TABLE schools ADD COLUMN IF NOT EXISTS login_prefix text NOT NULL DEFAULT '';
ALTER TABLE schools DROP CONSTRAINT IF EXISTS schools_login_prefix_check;
ALTER TABLE schools ADD CONSTRAINT schools_login_prefix_check CHECK (login_prefix ~ '^([a-z0-9]{1,16})?$');

DO $$
BEGIN
  IF current_schema() = 'public' AND to_regclass('public.school_registry') IS NOT NULL THEN
    ALTER TABLE school_registry ADD COLUMN IF NOT EXISTS login_prefix text NOT NULL DEFAULT '';
    ALTER TABLE school_registry DROP CONSTRAINT IF EXISTS school_registry_login_prefix_check;
    ALTER TABLE school_registry ADD CONSTRAINT school_registry_login_prefix_check CHECK (login_prefix ~ '^([a-z0-9]{1,16})?$');
    CREATE UNIQUE INDEX IF NOT EXISTS school_registry_login_prefix_uidx
      ON school_registry (lower(login_prefix))
      WHERE login_prefix <> '';
  END IF;
END $$;

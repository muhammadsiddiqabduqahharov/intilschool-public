-- Ensure schools.region and public.school_registry.region exist across all school schemas.
ALTER TABLE schools ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '';

DO $$ BEGIN
  IF current_schema() = 'public' AND to_regclass('public.school_registry') IS NOT NULL THEN
    ALTER TABLE school_registry ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '';
  END IF;
END $$;

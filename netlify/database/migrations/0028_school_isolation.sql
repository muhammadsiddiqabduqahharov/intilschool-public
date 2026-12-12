DROP INDEX IF EXISTS users_one_super_admin;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_super_admin_identity;
ALTER TABLE users ADD CONSTRAINT users_super_admin_identity CHECK (
  NOT is_super_admin OR (role='ADMIN' AND status='ACTIVE' AND archived_at IS NULL)
);
-- The existing public schema remains the first school; each new school gets
-- its own schema, users, sessions, migrations and all operational tables.
DO $$ BEGIN
  IF current_schema()='public' THEN
    CREATE TABLE IF NOT EXISTS school_registry (
      id uuid PRIMARY KEY, name text NOT NULL, schema_name text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO school_registry(id,name,schema_name)
      SELECT id,name,'public' FROM schools ORDER BY created_at LIMIT 1 ON CONFLICT DO NOTHING;
    CREATE TABLE IF NOT EXISTS global_platform_settings (
      singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
      maintenance_enabled boolean NOT NULL DEFAULT false,
      maintenance_message text NOT NULL DEFAULT 'Platformada rejalashtirilgan texnik ishlar olib borilmoqda.',
      maintenance_started_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO global_platform_settings(singleton) VALUES(true) ON CONFLICT DO NOTHING;
  END IF;
END $$;

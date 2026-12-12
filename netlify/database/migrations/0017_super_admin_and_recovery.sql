ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE users SET is_super_admin = TRUE
WHERE username = 'admin' AND role = 'ADMIN' AND status = 'ACTIVE' AND archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_one_super_admin ON users (is_super_admin) WHERE is_super_admin;
ALTER TABLE users ADD CONSTRAINT users_super_admin_identity CHECK (
  NOT is_super_admin OR (username = 'admin' AND role = 'ADMIN' AND status = 'ACTIVE' AND archived_at IS NULL)
);
ALTER TABLE users ALTER COLUMN region SET DEFAULT '';
ALTER TABLE users ALTER COLUMN district SET DEFAULT '';
ALTER TABLE users ALTER COLUMN address SET DEFAULT '';

-- Deferred foreign keys permit an atomic restore with self-referencing users.
-- Unlike disabling triggers, every reference is still verified before commit.
DO $$ DECLARE item RECORD; BEGIN
  FOR item IN SELECT conrelid::regclass AS table_name, conname
    FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE INITIALLY IMMEDIATE', item.table_name, item.conname);
  END LOOP;
END $$;

CREATE TABLE recovery_transfers (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('UPLOAD', 'DOWNLOAD')),
  chunk_count INTEGER NOT NULL CHECK (chunk_count BETWEEN 1 AND 256),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 hour'
);
CREATE TABLE recovery_chunks (
  transfer_id UUID NOT NULL REFERENCES recovery_transfers(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 255),
  payload BYTEA NOT NULL CHECK (octet_length(payload) <= 524288),
  PRIMARY KEY (transfer_id, chunk_index)
);

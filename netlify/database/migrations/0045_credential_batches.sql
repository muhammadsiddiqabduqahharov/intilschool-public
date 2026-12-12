-- Bulk temporary passwords (staff list, class sheet) are issued once per
-- operation id. The list is kept for a short while, encrypted with a key
-- derived from the issuing admin's password, so a lost response can be fetched
-- again instead of resetting everyone's password a second time.
CREATE TABLE credential_batches (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (char_length(scope) <= 200),
  payload bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX credential_batches_expires_idx ON credential_batches (expires_at);

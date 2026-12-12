-- One committed result per XP submission, including retries after connection loss.
CREATE TABLE xp_receipts (
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id UUID NOT NULL,
  payload_hash TEXT NOT NULL,
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (actor_id, request_id)
);
CREATE INDEX login_attempts_account_failures_idx ON login_attempts (username, attempted_at) WHERE succeeded = FALSE;

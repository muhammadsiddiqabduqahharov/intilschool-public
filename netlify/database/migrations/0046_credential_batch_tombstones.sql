-- Keep used operation ids after the secret result expires. A delayed retry
-- must never silently reset the same accounts again.
ALTER TABLE credential_batches ALTER COLUMN payload DROP NOT NULL;

-- Older profile forms saved an internal ID as PINFL. Clear only that known
-- generated, non-numeric value; never replace a legitimate 14-digit PINFL.
UPDATE users SET pinfl = ''
WHERE pinfl !~ '^[0-9]{14}$'
  AND (pinfl = left(replace(id::text, '-', ''), 14) OR pinfl = student_code);

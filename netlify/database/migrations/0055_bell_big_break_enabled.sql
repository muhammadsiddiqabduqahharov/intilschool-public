-- Allow each school to toggle the long/lunch break on or off while keeping
-- its configured placement and duration intact for easy re-enabling.
ALTER TABLE bell_schedule_settings
  ADD COLUMN IF NOT EXISTS big_break_enabled BOOLEAN NOT NULL DEFAULT TRUE;

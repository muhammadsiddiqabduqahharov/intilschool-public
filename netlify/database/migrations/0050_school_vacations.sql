-- 0050_school_vacations.sql
-- Ta'tillar va kanikullar (Vacations and Holidays): darslar va to'garaklar to'xtatiladigan davrlar.

CREATE TABLE IF NOT EXISTS school_vacations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(trim(title)) >= 2 AND char_length(title) <= 160),
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vacation_date_range_check CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS school_vacations_dates_idx
  ON school_vacations (is_active, start_date, end_date);

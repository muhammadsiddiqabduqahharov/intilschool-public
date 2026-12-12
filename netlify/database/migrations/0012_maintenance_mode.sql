CREATE TABLE IF NOT EXISTS platform_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  maintenance_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_message TEXT NOT NULL DEFAULT 'Platformada rejalashtirilgan texnik ishlar olib borilmoqda.',
  maintenance_started_at TIMESTAMPTZ,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (char_length(maintenance_message) BETWEEN 10 AND 300)
);

INSERT INTO platform_settings (singleton)
VALUES (TRUE)
ON CONFLICT (singleton) DO NOTHING;

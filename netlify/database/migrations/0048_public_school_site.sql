-- Existing private content stays private until an administrator publishes it.
ALTER TABLE news_posts ADD COLUMN is_public boolean NOT NULL DEFAULT false;
CREATE INDEX news_public_published ON news_posts (published_at DESC) WHERE is_public AND status='PUBLISHED' AND audience='ALL';
CREATE TABLE public_site_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  settings jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public_site_settings(singleton) VALUES(true);
CREATE TABLE public_teacher_profiles (
  teacher_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  biography text NOT NULL DEFAULT '' CHECK(char_length(biography)<=1200),
  photo text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS news_posts (
  id UUID PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  excerpt VARCHAR(400) NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('NEWS', 'ANNOUNCEMENT', 'EVENT', 'ACHIEVEMENT')),
  audience VARCHAR(20) NOT NULL DEFAULT 'ALL' CHECK (audience IN ('ALL', 'STUDENTS', 'TEACHERS', 'STAFF')),
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  cover_image_url TEXT,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  updated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_news_posts_visibility
  ON news_posts (status, published_at DESC, is_pinned DESC);

CREATE INDEX IF NOT EXISTS idx_news_posts_category
  ON news_posts (category, created_at DESC);

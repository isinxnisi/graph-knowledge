CREATE TABLE site_youtube_video_views (
  language text NOT NULL CHECK (language IN ('ja', 'en')),
  video_id text NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  view_count bigint CHECK (view_count >= 0),
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (language, video_id)
);
CREATE INDEX site_youtube_video_views_checked_at ON site_youtube_video_views (checked_at);

CREATE TABLE site_home_popular_video_theme (
  theme_id text NOT NULL,
  theme_revision integer NOT NULL CHECK (theme_revision > 0),
  media_generation integer NOT NULL CHECK (media_generation > 0),
  language text NOT NULL,
  video_id text NOT NULL,
  priority integer NOT NULL CHECK (priority > 0),
  PRIMARY KEY (theme_id, language),
  FOREIGN KEY (language, video_id) REFERENCES site_youtube_video_views (language, video_id) ON DELETE CASCADE
);

CREATE TABLE site_home_popular_refresh (
  id boolean PRIMARY KEY CHECK (id),
  completed_on date NOT NULL
);

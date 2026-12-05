CREATE TABLE site_theme_ogp_revision (
  theme_id text NOT NULL,
  generation integer NOT NULL CHECK (generation > 0),
  palette text NOT NULL CHECK (palette IN ('light','dark')),
  request_id uuid NOT NULL UNIQUE,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (theme_id,generation)
);

CREATE TABLE site_theme_share_link (
  environment text NOT NULL CHECK (environment IN ('beta','production')),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{12}$'),
  post_id uuid NOT NULL UNIQUE,
  theme_id text NOT NULL CHECK (theme_id ~ '^theme:'),
  theme_revision bigint NOT NULL CHECK (theme_revision > 0),
  language text NOT NULL CHECK (language IN ('ja','en')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (environment,code)
);

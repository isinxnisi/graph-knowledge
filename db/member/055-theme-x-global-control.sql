CREATE TABLE theme_x.control (
  environment text PRIMARY KEY CHECK (environment IN ('production','beta')),
  paused boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE SCHEMA theme_x;

CREATE TABLE theme_x.accounts (
  environment text NOT NULL CHECK (environment IN ('production','beta')),
  id text NOT NULL CHECK (id ~ '^[0-9]+$'),
  username text NOT NULL,
  mode text NOT NULL DEFAULT 'draft' CHECK (mode IN ('draft','auto')),
  paused boolean NOT NULL DEFAULT true,
  send_not_before timestamptz,
  version integer NOT NULL DEFAULT 1,
  settings jsonb NOT NULL DEFAULT '{"languages":["ja"],"times":["09:00","20:00"],"horizon":7,"daily":2,"monthly":62,"budgetCents":1240,"intervalMinutes":180}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (environment,id)
);

CREATE TABLE theme_x.credentials (
  environment text NOT NULL,
  account_id text NOT NULL,
  ciphertext text NOT NULL,
  expires_at timestamptz NOT NULL,
  refresh_until timestamptz,
  reconnect boolean NOT NULL DEFAULT false,
  PRIMARY KEY (environment,account_id),
  FOREIGN KEY (environment,account_id) REFERENCES theme_x.accounts(environment,id)
);

CREATE TABLE theme_x.oauth_states (
  digest text PRIMARY KEY,
  environment text NOT NULL,
  actor text NOT NULL,
  account_id text,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE theme_x.exclusions (
  environment text NOT NULL,
  account_id text NOT NULL,
  theme_id text NOT NULL,
  PRIMARY KEY (environment,account_id,theme_id),
  FOREIGN KEY (environment,account_id) REFERENCES theme_x.accounts(environment,id)
);

CREATE TABLE theme_x.posts (
  id uuid PRIMARY KEY,
  environment text NOT NULL,
  account_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('draft','scheduled','checking','sending','uncertain','posted','blocked','expired','cancelled')),
  version integer NOT NULL DEFAULT 1,
  theme_id text NOT NULL,
  theme_revision integer NOT NULL CHECK (theme_revision > 0),
  title text NOT NULL,
  language text NOT NULL CHECK (language IN ('ja','en')),
  video_language text NOT NULL CHECK (video_language IN ('ja','en')),
  video_id text NOT NULL,
  channel_id text NOT NULL,
  body text NOT NULL,
  link text NOT NULL,
  fact text NOT NULL,
  evidence jsonb NOT NULL,
  generation jsonb NOT NULL,
  scheduled_at timestamptz,
  next_check timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  x_id text,
  posted_at timestamptz,
  reason text,
  failures integer NOT NULL DEFAULT 0,
  reconcile_checks integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (environment,account_id) REFERENCES theme_x.accounts(environment,id),
  UNIQUE(environment,x_id)
);
CREATE INDEX theme_x_due ON theme_x.posts(environment,state,scheduled_at,next_check);
CREATE INDEX theme_x_history ON theme_x.posts(environment,account_id,created_at DESC);
CREATE UNIQUE INDEX theme_x_active_slot ON theme_x.posts(environment,account_id,scheduled_at)
  WHERE state IN ('scheduled','checking','sending','uncertain','posted');

CREATE TABLE theme_x.text_revisions (
  post_id uuid NOT NULL REFERENCES theme_x.posts(id),
  version integer NOT NULL,
  body text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,version)
);

CREATE TABLE theme_x.operations (
  environment text NOT NULL,
  operation_id uuid NOT NULL,
  content_hash text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (environment,operation_id)
);

CREATE TABLE theme_x.attempts (
  id uuid PRIMARY KEY,
  post_id uuid NOT NULL REFERENCES theme_x.posts(id),
  revision integer NOT NULL,
  text text NOT NULL,
  content_hash text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  result text NOT NULL DEFAULT 'started',
  estimated_cents integer NOT NULL,
  http_status integer,
  x_id text
);
CREATE INDEX theme_x_attempts_post ON theme_x.attempts(post_id,started_at);

CREATE TABLE theme_x.observations (
  post_id uuid NOT NULL REFERENCES theme_x.posts(id),
  hours integer NOT NULL CHECK (hours IN (24,168)),
  next_check timestamptz NOT NULL,
  claim_until timestamptz,
  claim_id uuid,
  sampled_at timestamptz,
  elapsed_seconds integer,
  status text NOT NULL DEFAULT 'pending',
  metrics jsonb,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY(post_id,hours)
);
CREATE INDEX theme_x_observation_due ON theme_x.observations(status,next_check);

CREATE TABLE theme_x.worker_status (
  environment text PRIMARY KEY,
  checked_at timestamptz NOT NULL,
  problem text
);

CREATE TABLE theme_x.api_reads (
  environment text NOT NULL,
  account_id text NOT NULL,
  day date NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  successful integer NOT NULL DEFAULT 0,
  PRIMARY KEY(environment,account_id,day)
);

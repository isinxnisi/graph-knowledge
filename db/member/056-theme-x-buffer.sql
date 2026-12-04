CREATE TABLE theme_x.buffer_targets (
  environment text PRIMARY KEY CHECK (environment IN ('production','beta')),
  account_id text NOT NULL,
  organization_id text NOT NULL,
  buffer_channel_id text NOT NULL UNIQUE,
  handle text NOT NULL,
  organization_name text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (environment,account_id) REFERENCES theme_x.accounts(environment,id)
);

CREATE TABLE theme_x.buffer_gate (
  environment text PRIMARY KEY CHECK (environment IN ('production','beta')),
  retry_at timestamptz,
  problem text,
  remaining integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE theme_x.buffer_usage (
  environment text NOT NULL,
  day date NOT NULL,
  reads integer NOT NULL DEFAULT 0,
  writes integer NOT NULL DEFAULT 0,
  PRIMARY KEY(environment,day)
);

ALTER TABLE theme_x.posts
  ADD COLUMN provider text NOT NULL DEFAULT 'direct' CHECK (provider IN ('direct','buffer')),
  ADD COLUMN buffer_id text,
  ADD COLUMN buffer_status text,
  ADD COLUMN published_url text,
  ADD COLUMN buffer_actions text[] NOT NULL DEFAULT '{}',
  ADD COLUMN buffer_lookup_id text,
  ADD COLUMN buffer_cancel_requested boolean NOT NULL DEFAULT false,
  ADD COLUMN buffer_cancel_started_at timestamptz;
ALTER TABLE theme_x.attempts
  ADD COLUMN provider text NOT NULL DEFAULT 'direct' CHECK (provider IN ('direct','buffer')),
  ADD COLUMN buffer_organization_id text,
  ADD COLUMN buffer_channel_id text,
  ADD COLUMN buffer_id text;
ALTER TABLE theme_x.observations ADD COLUMN provider_updated_at timestamptz;
ALTER TABLE theme_x.posts DROP CONSTRAINT posts_state_check;
ALTER TABLE theme_x.posts ADD CONSTRAINT posts_state_check
  CHECK (state IN ('draft','scheduled','checking','sending','uncertain','accepted','posted','blocked','expired','cancelled'));
ALTER TABLE theme_x.posts ADD CONSTRAINT posts_buffer_identity_check
  CHECK ((buffer_id IS NULL OR (provider='buffer' AND x_id IS NULL)) AND (state<>'accepted' OR buffer_id IS NOT NULL));
CREATE UNIQUE INDEX theme_x_buffer_post ON theme_x.posts(environment,buffer_id) WHERE buffer_id IS NOT NULL;
DROP INDEX theme_x.theme_x_active_slot;
CREATE UNIQUE INDEX theme_x_active_slot ON theme_x.posts(environment,account_id,scheduled_at)
  WHERE state IN ('scheduled','checking','sending','uncertain','accepted','posted');

-- Preserve IDs, receipts and send attempts. A direct request which crossed the
-- send boundary stays with its original provider.
UPDATE theme_x.posts p SET provider='buffer',
  state=CASE WHEN state='checking' THEN 'scheduled' ELSE state END,
  lease_id=NULL,lease_until=NULL,next_check=NULL
WHERE state IN ('draft','scheduled','checking','blocked')
  AND NOT EXISTS (SELECT 1 FROM theme_x.attempts a WHERE a.post_id=p.id
    AND a.result IN ('started','uncertain','posted'));
ALTER TABLE theme_x.posts ALTER COLUMN provider SET DEFAULT 'buffer';

-- The previous binary omits provider when inserting a send attempt. Its INSERT
-- must fail before the network call, even if that binary is accidentally started.
CREATE FUNCTION theme_x.require_buffer_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider <> 'buffer' OR NEW.buffer_organization_id IS NULL OR NEW.buffer_channel_id IS NULL THEN
    RAISE EXCEPTION 'The direct X delivery route has been retired';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER theme_x_buffer_attempt_only BEFORE INSERT ON theme_x.attempts
  FOR EACH ROW EXECUTE FUNCTION theme_x.require_buffer_attempt();

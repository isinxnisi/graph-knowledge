ALTER TABLE theme_x.buffer_targets
  ADD COLUMN language text CHECK (language IN ('ja', 'en')),
  DROP CONSTRAINT buffer_targets_pkey,
  ADD PRIMARY KEY (environment, account_id);
CREATE UNIQUE INDEX theme_x_buffer_language
  ON theme_x.buffer_targets(environment, language) WHERE language IS NOT NULL;

-- The existing environment row remains the shared credential/rate-limit gate.
ALTER TABLE theme_x.buffer_gate
  ADD COLUMN buffer_channel_id text NOT NULL DEFAULT '',
  DROP CONSTRAINT buffer_gate_pkey,
  ADD PRIMARY KEY (environment, buffer_channel_id);

CREATE OR REPLACE FUNCTION theme_x.require_buffer_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider <> 'buffer' OR NEW.buffer_organization_id IS NULL OR NEW.buffer_channel_id IS NULL THEN
    RAISE EXCEPTION 'The direct X delivery route has been retired';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM theme_x.posts p
    JOIN theme_x.buffer_targets t ON t.environment = p.environment AND t.account_id = p.account_id
    WHERE p.id = NEW.post_id
      AND t.organization_id = NEW.buffer_organization_id
      AND t.buffer_channel_id = NEW.buffer_channel_id
      AND (t.language IS NULL OR (p.language = t.language AND p.video_language = t.language))
  ) THEN
    RAISE EXCEPTION 'Delivery does not match the registered Buffer destination';
  END IF;
  RETURN NEW;
END
$$;

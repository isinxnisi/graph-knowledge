ALTER TABLE theme_x.posts
  ADD COLUMN adopted_at timestamptz,
  ADD COLUMN auto_schedule boolean NOT NULL DEFAULT false;

-- Future reservations already accepted by the previous scheduler retain their times.
UPDATE theme_x.posts
SET auto_schedule = true
WHERE provider = 'buffer' AND state IN ('scheduled', 'checking');

-- Product-only drafts and releases reference existing immutable product editions.
CREATE TABLE theme_product_event (
 sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id uuid NOT NULL UNIQUE,
 owner_id uuid REFERENCES "user"(id) ON DELETE SET NULL,
 digest text NOT NULL,
 theme_id text NOT NULL,
 product_id text NOT NULL,
 revision integer NOT NULL,
 action text NOT NULL CHECK (action IN ('stage','publish')),
 targets jsonb NOT NULL CHECK (jsonb_typeof(targets)='array'),
 theme_revision integer,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY (product_id,revision) REFERENCES product_editorial_version(id,revision) ON DELETE RESTRICT,
 CHECK ((action='publish')=(theme_revision IS NOT NULL))
);
CREATE INDEX theme_product_event_head ON theme_product_event(theme_id,product_id,action,sequence DESC);

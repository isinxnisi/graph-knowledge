-- Keep immutable product editions and record removal for the specific theme.
ALTER TABLE theme_product_event
 DROP CONSTRAINT theme_product_event_action_check,
 ADD CONSTRAINT theme_product_event_action_check CHECK (action IN ('stage','publish','remove'));

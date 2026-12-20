-- Stored envelope size lets pagination and quotas avoid detoasting ciphertexts.
ALTER TABLE ops ADD COLUMN size integer;
UPDATE ops SET size = length(ct);
ALTER TABLE ops ALTER COLUMN size SET NOT NULL;

-- Provider event time: billing webhooks may arrive out of order.
ALTER TABLE subscriptions ADD COLUMN provider_event_at bigint;

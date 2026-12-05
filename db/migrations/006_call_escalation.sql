-- B3: the alert sent to the supervisor channel when a call ends in hardship, a dispute or a do-not-call request.
-- escalation_status is sent | mocked | failed. NULL means no alert (not an escalation, or an arena run).
-- 'sending' is a short-lived claim so a repeated Bolna update can't raise the same alert twice.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS escalation_status TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS escalation_error TEXT;
-- The Outbox row this alert was logged in.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS escalation_outbox_id INTEGER;

-- B2: the WhatsApp confirmation sent after a promise to pay, and how it went.
-- whatsapp_status is sent | mocked | failed. NULL means no confirmation was attempted (no promise, or an arena run).
-- 'sending' is a short-lived claim that stops a repeated Bolna webhook from confirming the same promise twice.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS whatsapp_status TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS whatsapp_error TEXT;
-- The Outbox row this confirmation was logged in.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS whatsapp_outbox_id INTEGER;

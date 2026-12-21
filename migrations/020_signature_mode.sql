-- The authorizer chooses, per challan, whether the printed copy carries the online signature or is signed by hand.
ALTER TABLE challan ADD COLUMN signature_mode text CHECK (signature_mode IN ('online', 'offline'));
UPDATE challan SET signature_mode = 'online' WHERE approved_at IS NOT NULL;

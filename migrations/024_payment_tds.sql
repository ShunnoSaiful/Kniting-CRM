-- TDS withheld on a payment. It reduces the bill balance like a payment does: balance = bill - payment - TDS.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS tds numeric(14,2) NOT NULL DEFAULT 0 CHECK (tds >= 0);

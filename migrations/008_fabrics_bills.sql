-- Phase 3 part 2: Fabrics Delivery / Fabrics Received lines, bill type on the challan, and Bills.
ALTER TABLE challan
  ADD COLUMN external_challan_no text,        -- the sender's own number, for fabrics_received
  ADD COLUMN received_by         text,
  ADD COLUMN receiver_contact    text,
  ADD COLUMN bill_type           text CHECK (bill_type IN ('bill', 'no_bill', 'pending')),
  ADD COLUMN reference_bill_no   text;        -- supplier's bill number typed by hand; duplicates only warn

CREATE TABLE fabrics_movement (
  id          bigserial PRIMARY KEY,
  challan_id  bigint NOT NULL REFERENCES challan (id),
  position    smallint NOT NULL,
  job_id      bigint NOT NULL REFERENCES job (id),
  roll        text,
  qty         numeric(12,3) NOT NULL CHECK (qty > 0),
  rate        numeric(12,2) NOT NULL DEFAULT 0 CHECK (rate >= 0),   -- copied from the Job when the line is made; 0 for no_bill
  UNIQUE (challan_id, position)
);
CREATE INDEX fabrics_movement_job_idx ON fabrics_movement (job_id);

CREATE TABLE bill (
  id          bigserial PRIMARY KEY,
  bill_no     text NOT NULL UNIQUE,           -- BN-YYMM###; kept for good, even when voided
  challan_id  bigint NOT NULL REFERENCES challan (id),
  party_id    bigint NOT NULL REFERENCES party (id),
  side        text NOT NULL CHECK (side IN ('receivable', 'payable')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  voided_at   timestamptz,
  void_reason text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id)
);
-- One active bill per challan; voided ones stay for the record.
CREATE UNIQUE INDEX bill_one_active_per_challan ON bill (challan_id) WHERE status = 'active';

-- The total is never typed or stored: it is the sum of rate x qty over the challan's lines.
CREATE VIEW bill_total AS
  SELECT b.id AS bill_id, coalesce(sum(round(f.rate * f.qty, 2)), 0)::numeric(14,2) AS total
    FROM bill b LEFT JOIN fabrics_movement f ON f.challan_id = b.challan_id GROUP BY b.id;

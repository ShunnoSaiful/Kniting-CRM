-- Wastage Delivery: a numbered challan (same CN series as the others) whose lines are priced and billed straight away.
ALTER TABLE challan DROP CONSTRAINT challan_kind_check;
ALTER TABLE challan ADD CONSTRAINT challan_kind_check CHECK (kind IN ('yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery'));

CREATE TABLE wastage_line (
  id          bigserial PRIMARY KEY,
  challan_id  bigint NOT NULL REFERENCES challan (id),
  position    smallint NOT NULL,
  description text NOT NULL,
  bag_roll    text,
  qty         numeric(12,3) NOT NULL CHECK (qty > 0),
  rate        numeric(12,2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  UNIQUE (challan_id, position)
);

-- A bill's total is the sum of rate x qty over its challan's lines, whichever kind of line the challan has.
CREATE OR REPLACE VIEW bill_total AS
  SELECT b.id AS bill_id,
         (coalesce((SELECT sum(round(f.rate * f.qty, 2)) FROM fabrics_movement f WHERE f.challan_id = b.challan_id), 0)
        + coalesce((SELECT sum(round(w.rate * w.qty, 2)) FROM wastage_line w WHERE w.challan_id = b.challan_id), 0))::numeric(14,2) AS total
    FROM bill b;

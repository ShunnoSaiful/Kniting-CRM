-- An LC folder exists only when someone creates it (or makes a PI / LC document inside it); parties no longer get one automatically.
CREATE TABLE IF NOT EXISTS lc_folder (
  party_id   bigint PRIMARY KEY REFERENCES party (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint REFERENCES app_user (id)
);
INSERT INTO lc_folder (party_id)
  SELECT DISTINCT party_id FROM (SELECT party_id FROM proforma_invoice WHERE deleted_at IS NULL UNION SELECT party_id FROM lc_doc WHERE deleted_at IS NULL) x
  ON CONFLICT DO NOTHING;

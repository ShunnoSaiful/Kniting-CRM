-- Phase 3, first part: challans (header) and their yarn lines. Fabrics columns and lines come with the fabrics screens.
CREATE TABLE challan (
  id                  bigserial PRIMARY KEY,
  kind                text NOT NULL CHECK (kind IN ('yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received')),
  challan_no          text UNIQUE,                    -- CN-YYMM###; empty for fabrics_received
  gate_pass_no        text UNIQUE,                    -- GP-YYMM###, one per outgoing challan
  doc_date            date NOT NULL,
  entered_at          timestamptz NOT NULL DEFAULT now(),   -- set once; decides the challan month
  party_id            bigint NOT NULL REFERENCES party (id),
  vehicle_no          text,
  remarks             text,
  approved_by         bigint REFERENCES app_user (id),      -- an authorizer; a challan prints only once this is set
  approved_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          bigint REFERENCES app_user (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          bigint REFERENCES app_user (id),
  deleted_at          timestamptz,
  deleted_by          bigint REFERENCES app_user (id),
  CHECK ((approved_by IS NULL) = (approved_at IS NULL))
);
CREATE INDEX challan_party_idx ON challan (party_id);
CREATE INDEX challan_kind_date_idx ON challan (kind, doc_date);

CREATE TABLE yarn_movement (
  id            bigserial PRIMARY KEY,
  challan_id    bigint NOT NULL REFERENCES challan (id),
  position      smallint NOT NULL,
  job_id        bigint NOT NULL REFERENCES job (id),
  bag_ctn       text,
  program_qty   numeric(12,3) CHECK (program_qty >= 0),
  delivery_qty  numeric(12,3) NOT NULL CHECK (delivery_qty > 0),
  UNIQUE (challan_id, position)
);
CREATE INDEX yarn_movement_job_idx ON yarn_movement (job_id);

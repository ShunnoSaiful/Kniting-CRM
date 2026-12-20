-- Phase 2: Jobs created by Yarn Received, with their yarn lines and attribute lists.
CREATE TABLE job (
  id                  bigserial PRIMARY KEY,
  job_seq             integer NOT NULL UNIQUE,
  job_id              text NOT NULL UNIQUE,          -- A001 .. Z999, AA001 ..; never changes, never reused
  received_date       date NOT NULL,
  party_id            bigint NOT NULL REFERENCES party (id),
  supplier_challan_no text,
  buyer               text,
  vehicle_no          text,
  order_no            text,
  program_no          text,
  transport_cost      integer CHECK (transport_cost >= 0),
  conveyance          integer CHECK (conveyance >= 0),
  program_qty         numeric(12,3) CHECK (program_qty >= 0),
  rate                numeric(12,2) CHECK (rate >= 0),   -- the one rate for the Job, BDT; may be filled in later
  fabric_type         text,                               -- the one F/T for the Job, for example S/J
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          bigint REFERENCES app_user (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          bigint REFERENCES app_user (id),
  deleted_at          timestamptz,
  deleted_by          bigint REFERENCES app_user (id)
);
CREATE INDEX job_party_idx ON job (party_id);
CREATE INDEX job_received_idx ON job (received_date);

-- The Job ID is a promise to the factory floor: once printed on a slip it must not change.
CREATE FUNCTION job_id_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.job_id <> OLD.job_id OR NEW.job_seq <> OLD.job_seq THEN
    RAISE EXCEPTION 'a Job ID cannot be changed';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER job_id_immutable BEFORE UPDATE ON job FOR EACH ROW EXECUTE FUNCTION job_id_immutable();

CREATE TABLE job_yarn_line (
  id        bigserial PRIMARY KEY,
  job_id    bigint NOT NULL REFERENCES job (id),
  position  smallint NOT NULL,
  count     text,
  brand     text,
  lot       text,
  bag_ctn   text,
  qty       numeric(12,3) NOT NULL CHECK (qty > 0),
  UNIQUE (job_id, position)
);

CREATE TABLE job_attribute (
  id        bigserial PRIMARY KEY,
  job_id    bigint NOT NULL REFERENCES job (id),
  kind      text NOT NULL CHECK (kind IN ('m_dia', 'f_dia', 'sl', 'f_gsm', 'color')),
  position  smallint NOT NULL,
  value     text NOT NULL,
  UNIQUE (job_id, kind, position)
);

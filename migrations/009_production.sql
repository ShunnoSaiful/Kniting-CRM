-- Production: machines, knitting entries by shift, and Balance Yarn left on a machine when its Job changes.
CREATE TABLE machine (
  id                bigserial PRIMARY KEY,
  mc_no             text NOT NULL,
  job_change_prompt boolean NOT NULL DEFAULT true,   -- off: changing the Job on this machine skips the Balance Yarn pop-up
  active            boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        bigint REFERENCES app_user (id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        bigint REFERENCES app_user (id),
  deleted_at        timestamptz,
  deleted_by        bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX machine_no_key ON machine (lower(mc_no)) WHERE deleted_at IS NULL;

CREATE TABLE production_entry (
  id          bigserial PRIMARY KEY,
  entry_date  date NOT NULL,
  machine_id  bigint NOT NULL REFERENCES machine (id),
  job_id      bigint NOT NULL REFERENCES job (id),
  operator    text,
  shift       text NOT NULL CHECK (shift IN ('a', 'b')),
  roll        text,
  qty         numeric(12,3) NOT NULL CHECK (qty > 0),
  rate        numeric(12,2) NOT NULL DEFAULT 0 CHECK (rate >= 0),    -- copied from the Job when saved
  amount      numeric(14,2) GENERATED ALWAYS AS (round(rate * qty, 2)) STORED,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE INDEX production_entry_date_idx ON production_entry (entry_date);
CREATE INDEX production_entry_machine_idx ON production_entry (machine_id, entry_date);
CREATE INDEX production_entry_job_idx ON production_entry (job_id);

CREATE TABLE balance_yarn (
  id            bigserial PRIMARY KEY,
  entry_date    date NOT NULL,                       -- the day the yarn was left on the machine
  machine_id    bigint NOT NULL REFERENCES machine (id),
  job_id        bigint NOT NULL REFERENCES job (id), -- the Job the machine is leaving
  yarn_line_id  bigint NOT NULL REFERENCES job_yarn_line (id),
  bag_ctn       text,
  qty           numeric(12,3) NOT NULL CHECK (qty > 0),
  production_entry_id bigint REFERENCES production_entry (id),   -- the entry whose save asked for it
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    bigint REFERENCES app_user (id)
);
CREATE INDEX balance_yarn_job_idx ON balance_yarn (job_id);
